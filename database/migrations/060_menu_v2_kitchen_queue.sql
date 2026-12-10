-- PH-050M3: isolated read-only kitchen projection. Never mixes legacy orders.
begin;
create function pothead_private.menu_v2_kitchen_queue(p_drop uuid,p_slot uuid,p_offset integer) returns jsonb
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
  select pr.reservation_id as id,pr.revision,pr.slot_id,pr.kitchen,pr.confirmed_at,ps.starts_at,ps.ends_at,sh.demand
  from pothead_private.menu_v2_paid_rehearsals pr
  join pothead_private.menu_v2_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid'
  join pothead_private.menu_v2_stock_holds sh on sh.id=pr.reservation_id and sh.drop_id=pr.drop_id and sh.state='held'
  join pothead_private.pickup_slots ps on ps.id=pr.slot_id and ps.drop_id=pr.drop_id
  where pr.drop_id=p_drop and (p_slot is null or pr.slot_id=p_slot)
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
  select id,revision,slot_id,kitchen,confirmed_at,starts_at,ends_at from paid order by starts_at,confirmed_at,id limit 20 offset p_offset
 )
 select jsonb_build_object('drop',p_drop,'slot',p_slot,'offset',p_offset,'previewOnly',true,'queueTotal',(select count(*) from paid),
 'potatoes',(select coalesce(sum((demand->>'potato')::bigint),0) from paid),
 'queue',(select coalesce(jsonb_agg(to_jsonb(page) order by starts_at,confirmed_at,id),'[]'::jsonb) from page),
 'requirements',(select coalesce(jsonb_agg(to_jsonb(totals) order by revision,key),'[]'::jsonb) from totals),
 'slots',(select coalesce(jsonb_agg(jsonb_build_object('id',ps.id,'starts_at',ps.starts_at,'ends_at',ps.ends_at,'paidOrders',(select count(*) from paid where slot_id=ps.id),'paidPotatoes',(select coalesce(sum((demand->>'potato')::bigint),0) from paid where slot_id=ps.id)) order by ps.starts_at),'[]'::jsonb) from pothead_private.pickup_slots ps where ps.drop_id=p_drop and (p_slot is null or ps.id=p_slot)))
 into result;
 return result;
end $$;
create function public.pothead_preview_menu_v2_kitchen(p_drop uuid,p_slot uuid,p_offset integer) returns jsonb
language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_kitchen_queue(p_drop,p_slot,p_offset);$$;
revoke all on function pothead_private.menu_v2_kitchen_queue(uuid,uuid,integer),public.pothead_preview_menu_v2_kitchen(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_kitchen_queue(uuid,uuid,integer),public.pothead_preview_menu_v2_kitchen(uuid,uuid,integer) to authenticated;
commit;
