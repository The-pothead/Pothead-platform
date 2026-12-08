-- PH-050M3: immutable paid rehearsal receipts and isolated gross reporting.
begin;
create function pothead_private.menu_v2_receipt(p_drop uuid,p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_id is null then raise exception 'PH_INVALID_V2_RECEIPT';end if;
 select jsonb_build_object('id',pr.reservation_id,'drop',pr.drop_id,'revision',pr.revision,'pickupAt',ps.starts_at,'confirmedAt',pr.confirmed_at,'amounts',pr.amounts,'kitchen',pr.kitchen,'previewOnly',true,'paymentState','test_paid')
 into r from pothead_private.menu_v2_paid_rehearsals pr
 join pothead_private.menu_v2_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid'
 join pothead_private.pickup_slots ps on ps.id=pr.slot_id and ps.drop_id=pr.drop_id
 where pr.drop_id=p_drop and pr.reservation_id=p_id;
 if not found then raise exception 'PH_V2_RECEIPT_UNAVAILABLE';end if;
 return r;
end $$;

create function pothead_private.menu_v2_finance(p_drop uuid,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_offset is null or p_offset<0 or p_offset>10000 or p_offset%20<>0 then raise exception 'PH_INVALID_V2_FINANCE';end if;
 if not exists(select 1 from pothead_private.drops where id=p_drop) then raise exception 'PH_INVALID_DROP';end if;
 with paid as materialized (
  select pr.reservation_id as id,pr.revision,pr.amounts,pr.confirmed_at,ps.starts_at as pickup_at,(pr.kitchen->>'jumboPotatoes')::bigint as potatoes
  from pothead_private.menu_v2_paid_rehearsals pr
  join pothead_private.menu_v2_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid'
  join pothead_private.pickup_slots ps on ps.id=pr.slot_id and ps.drop_id=pr.drop_id
  where pr.drop_id=p_drop
 ), category as (
  select l.value->>'kind' as kind,sum((l.value->>'cents')::bigint) as cents,count(*) as charge_lines
  from paid p cross join lateral jsonb_array_elements(p.amounts->'lines') l group by l.value->>'kind'
 ), page as (
  select id,revision,confirmed_at,pickup_at,potatoes,(amounts->>'subtotalCents')::bigint as subtotal_cents,(amounts->>'taxCents')::bigint as tax_cents,(amounts->>'totalCents')::bigint as total_cents
  from paid order by confirmed_at desc,id limit 20 offset p_offset
 )
 select jsonb_build_object('previewOnly',true,'drop',p_drop,'offset',p_offset,'currency','usd',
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
create function public.pothead_preview_menu_v2_receipt(p_drop uuid,p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_receipt(p_drop,p_id);$$;
create function public.pothead_preview_menu_v2_finance(p_drop uuid,p_offset integer) returns jsonb
language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_finance(p_drop,p_offset);$$;
revoke all on function pothead_private.menu_v2_receipt(uuid,uuid),public.pothead_preview_menu_v2_receipt(uuid,uuid),pothead_private.menu_v2_finance(uuid,integer),public.pothead_preview_menu_v2_finance(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_receipt(uuid,uuid),public.pothead_preview_menu_v2_receipt(uuid,uuid),pothead_private.menu_v2_finance(uuid,integer),public.pothead_preview_menu_v2_finance(uuid,integer) to authenticated;
commit;
