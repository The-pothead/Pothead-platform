-- PH-051K: isolated, paid-only customer test kitchen and gross financial projections.
begin;
create function pothead_private.menu_v2_customer_kitchen_queue(p_drop uuid,p_slot uuid,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;d pothead_private.drops%rowtype;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_offset is null or p_offset<0 or p_offset>10000 or p_offset%20<>0 then raise exception 'PH_INVALID_V2_KITCHEN';end if;
 select * into d from pothead_private.drops where id=p_drop;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 if p_slot is not null and not exists(select 1 from pothead_private.pickup_slots where id=p_slot and drop_id=p_drop) then raise exception 'PH_INVALID_V2_KITCHEN';end if;
 -- Each paid outcome appears exactly once. Pending or expired reservations
 -- never enter the queue. Prep totals cover the full scope, not just the page.
 with paid as materialized (
  select pr.reservation_id as id,a.revision,a.slot_id,pr.kitchen,pr.confirmed_at,ps.starts_at,ps.ends_at,a.demand,jsonb_build_object('name',pd.pickup_name,'color',pd.vehicle_color,'make',pd.vehicle_make,'model',pd.vehicle_model) as pickup
  from pothead_private.menu_v2_customer_test_paid pr
  join pothead_private.menu_v2_customer_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid'
  join pothead_private.menu_v2_customer_allocations a on a.id=pr.reservation_id and a.state='consumed'
  left join pothead_private.menu_v2_customer_pickup_details pd on pd.reservation_id=a.id
  join pothead_private.pickup_slots ps on ps.id=a.slot_id and ps.drop_id=a.drop_id
  where a.drop_id=p_drop and (p_slot is null or a.slot_id=p_slot)
 ), resources as (
  select p.revision,v.key,sum((v.value#>>'{}')::bigint) as quantity
  from paid p cross join lateral jsonb_each(p.demand) v
  where v.key not like 'slot:%' and v.key not like 'recipe:%'
  group by p.revision,v.key
 ), totals as (
  select r.revision,r.key,r.quantity,
   case when r.key like 'ingredient:%' then 'sixteenths_oz' else 'count' end as unit,
   case when r.key='potato' then 'Jumbo potatoes' when r.key='container' then 'Separate topping containers'
    when r.key='dessert' then s.dessert->'payload'->>'dessertName'
    when r.key like 'ingredient:%' then s.catalog->('topping:'||split_part(r.key,':',2))->'payload'->>'label'
    else s.catalog->r.key->'payload'->>'label' end as label
  from resources r join pothead_private.menu_v2_drop_snapshots s on s.drop_id=p_drop and s.revision=r.revision
 ), page as (
  select id,revision,slot_id,kitchen,confirmed_at,starts_at,ends_at,pickup from paid order by starts_at,confirmed_at,id limit 20 offset p_offset
 )
 select jsonb_build_object('drop',p_drop,'slot',p_slot,'offset',p_offset,'previewOnly',true,'scope','customer_test','queueTotal',(select count(*) from paid),
 'potatoes',(select coalesce(sum((demand->>'potato')::bigint),0) from paid),
 'queue',(select coalesce(jsonb_agg(to_jsonb(page) order by starts_at,confirmed_at,id),'[]'::jsonb) from page),
 'requirements',(select coalesce(jsonb_agg(to_jsonb(totals) order by revision,key),'[]'::jsonb) from totals),
 'slots',(select coalesce(jsonb_agg(jsonb_build_object('id',ps.id,'starts_at',ps.starts_at,'ends_at',ps.ends_at,'paidOrders',(select count(*) from paid where slot_id=ps.id),'paidPotatoes',(select coalesce(sum((demand->>'potato')::bigint),0) from paid where slot_id=ps.id)) order by ps.starts_at),'[]'::jsonb) from pothead_private.pickup_slots ps where ps.drop_id=p_drop and (p_slot is null or ps.id=p_slot)))
 into result;
 return result;
end $$;

create function pothead_private.menu_v2_customer_receipt(p_drop uuid,p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_id is null then raise exception 'PH_INVALID_V2_RECEIPT';end if;
 select jsonb_build_object('id',pr.reservation_id,'drop',a.drop_id,'revision',a.revision,'pickupAt',ps.starts_at,'confirmedAt',pr.confirmed_at,'amounts',pr.amounts,'kitchen',pr.kitchen,'previewOnly',true,'scope','customer_test','paymentState','test_paid')
 into r from pothead_private.menu_v2_customer_test_paid pr
 join pothead_private.menu_v2_customer_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid'
 join pothead_private.menu_v2_customer_allocations a on a.id=pr.reservation_id and a.state='consumed'
 join pothead_private.pickup_slots ps on ps.id=a.slot_id and ps.drop_id=a.drop_id
 where a.drop_id=p_drop and pr.reservation_id=p_id;
 if not found then raise exception 'PH_V2_RECEIPT_UNAVAILABLE';end if;
 return r;
end $$;

create function pothead_private.menu_v2_customer_finance(p_drop uuid,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_offset is null or p_offset<0 or p_offset>10000 or p_offset%20<>0 then raise exception 'PH_INVALID_V2_FINANCE';end if;
 if not exists(select 1 from pothead_private.drops where id=p_drop) then raise exception 'PH_INVALID_DROP';end if;
 with paid as materialized (
  select pr.reservation_id as id,a.revision,pr.amounts,pr.confirmed_at,ps.starts_at as pickup_at,(pr.kitchen->>'jumboPotatoes')::bigint as potatoes
  from pothead_private.menu_v2_customer_test_paid pr
  join pothead_private.menu_v2_customer_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid'
  join pothead_private.menu_v2_customer_allocations a on a.id=pr.reservation_id and a.state='consumed'
 join pothead_private.pickup_slots ps on ps.id=a.slot_id and ps.drop_id=a.drop_id
  where a.drop_id=p_drop
 ), category as (
  select l.value->>'kind' as kind,sum((l.value->>'cents')::bigint) as cents,count(*) as charge_lines
  from paid p cross join lateral jsonb_array_elements(p.amounts->'lines') l group by l.value->>'kind'
 ), page as (
  select id,revision,confirmed_at,pickup_at,potatoes,(amounts->>'subtotalCents')::bigint as subtotal_cents,(amounts->>'taxCents')::bigint as tax_cents,(amounts->>'totalCents')::bigint as total_cents
  from paid order by confirmed_at desc,id limit 20 offset p_offset
 )
 select jsonb_build_object('previewOnly',true,'scope','customer_test','drop',p_drop,'offset',p_offset,'currency','usd',
 'paidOrders',(select count(*) from paid),
 'potatoes',(select coalesce(sum(potatoes),0) from paid),
 'subtotalCents',(select coalesce(sum((amounts->>'subtotalCents')::bigint),0) from paid),
 'taxCents',(select coalesce(sum((amounts->>'taxCents')::bigint),0) from paid),
 'totalCents',(select coalesce(sum((amounts->>'totalCents')::bigint),0) from paid),
 'categories',(select coalesce(jsonb_agg(to_jsonb(category) order by kind),'[]'::jsonb) from category),
 'receipts',(select coalesce(jsonb_agg(to_jsonb(page) order by confirmed_at desc,id),'[]'::jsonb) from page))
 into r;
 return r;
end $$;

create function public.pothead_preview_menu_v2_customer_kitchen(p_drop uuid,p_slot uuid,p_offset integer) returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_customer_kitchen_queue(p_drop,p_slot,p_offset);$$;
revoke all on function pothead_private.menu_v2_customer_kitchen_queue(uuid,uuid,integer),public.pothead_preview_menu_v2_customer_kitchen(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_kitchen_queue(uuid,uuid,integer),public.pothead_preview_menu_v2_customer_kitchen(uuid,uuid,integer) to authenticated;
create function public.pothead_preview_menu_v2_customer_receipt(p_drop uuid,p_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_customer_receipt(p_drop,p_id);$$;
revoke all on function pothead_private.menu_v2_customer_receipt(uuid,uuid),public.pothead_preview_menu_v2_customer_receipt(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_receipt(uuid,uuid),public.pothead_preview_menu_v2_customer_receipt(uuid,uuid) to authenticated;
create function public.pothead_preview_menu_v2_customer_finance(p_drop uuid,p_offset integer) returns jsonb language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_customer_finance(p_drop,p_offset);$$;
revoke all on function pothead_private.menu_v2_customer_finance(uuid,integer),public.pothead_preview_menu_v2_customer_finance(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_finance(uuid,integer),public.pothead_preview_menu_v2_customer_finance(uuid,integer) to authenticated;
commit;
