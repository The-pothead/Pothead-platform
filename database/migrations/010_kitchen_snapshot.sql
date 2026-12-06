-- PH-023: read-only kitchen and pickup snapshot, scoped to one demo drop.
begin;
create function pothead_private.preview_kitchen(p_drop uuid,p_slot uuid,p_status text,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or not exists(select 1 from pothead_private.drops where id=p_drop) or p_status is null or p_status not in ('all','confirmed','preparing','ready','collected','cancelled') or p_offset is null or p_offset not between 0 and 1000000 then raise exception 'PH_INVALID_KITCHEN_FILTER'; end if;
 if p_slot is not null and not exists(select 1 from pothead_private.pickup_slots where id=p_slot and drop_id=p_drop) then raise exception 'PH_INVALID_KITCHEN_FILTER'; end if;
 with scoped as materialized (
  select o.* from pothead_private.orders o where o.drop_id=p_drop and o.mode='demo' and (p_slot is null or o.pickup_slot_id=p_slot)
 ), filtered as materialized (
  select * from scoped where p_status='all' or status=p_status
 ), page as (
  select f.*,s.starts_at,s.ends_at from filtered f join pothead_private.pickup_slots s on s.id=f.pickup_slot_id order by s.starts_at,f.created_at,f.id limit 50 offset p_offset
 ), counts as (
  select status,count(*) as orders,sum(quantity_potatoes) as potatoes from scoped group by status
 ), production as (
  select l.menu_item_id,l.menu_name_snapshot as name,
   sum(l.quantity_potatoes) filter(where o.status='confirmed') as to_prepare,
   sum(l.quantity_potatoes) filter(where o.status='preparing') as preparing,
   sum(l.quantity_potatoes) filter(where o.status='ready') as ready,
   sum(l.quantity_potatoes) filter(where o.status='collected') as collected
  from scoped o join pothead_private.order_lines l on l.order_id=o.id where o.status<>'cancelled'
  group by l.menu_item_id,l.menu_name_snapshot
 ), requirements as (
  select r.inventory_item_id,r.name_snapshot as name,r.unit_snapshot as unit,
  coalesce(sum(r.quantity_base) filter(where r.state='allocated'),0) as allocated,
  coalesce(sum(r.quantity_base) filter(where r.state='used'),0) as planned_used,
  coalesce(sum(r.quantity_base) filter(where r.state='released'),0) as released,
  coalesce(sum(r.quantity_base) filter(where r.state='allocated' and not r.stock_tracked),0) as untracked_allocated
  from scoped o join pothead_private.order_inventory_requirements r on r.order_id=o.id
  group by r.inventory_item_id,r.name_snapshot,r.unit_snapshot
 ), slots as (
  select s.id,s.starts_at,s.ends_at,s.capacity_potatoes,
   coalesce(sum(o.quantity_potatoes) filter(where o.status<>'cancelled'),0) as booked,
   count(o.id) filter(where o.status='confirmed') as confirmed_orders,
   count(o.id) filter(where o.status='preparing') as preparing_orders,
   count(o.id) filter(where o.status='ready') as ready_orders,
   count(o.id) filter(where o.status='collected') as collected_orders,
   count(o.id) filter(where o.status='cancelled') as cancelled_orders
  from pothead_private.pickup_slots s left join scoped o on o.pickup_slot_id=s.id
  where s.drop_id=p_drop and (p_slot is null or s.id=p_slot) group by s.id
 )
 select jsonb_build_object(
 'counts',(select coalesce(jsonb_agg(to_jsonb(c) order by c.status),'[]'::jsonb) from counts c),
 'production',(select coalesce(jsonb_agg(to_jsonb(p) order by p.name),'[]'::jsonb) from production p),
 'requirements',(select coalesce(jsonb_agg(to_jsonb(r) order by r.name,r.unit),'[]'::jsonb) from requirements r),
 'slots',(select coalesce(jsonb_agg(to_jsonb(s) order by s.starts_at),'[]'::jsonb) from slots s),
 'queue_total',(select count(*) from filtered),
 'queue',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'status',p.status,'quantity',p.quantity_potatoes,'starts_at',p.starts_at,'ends_at',p.ends_at,
 'items',(select coalesce(jsonb_agg(jsonb_build_object('name',l.menu_name_snapshot,'quantity',l.quantity_potatoes) order by l.menu_item_id),'[]'::jsonb) from pothead_private.order_lines l where l.order_id=p.id)) order by p.starts_at,p.created_at,p.id),'[]'::jsonb) from page p)
 ) into result;
 return result;
end $$;
create function public.pothead_preview_kitchen(p_drop uuid,p_slot uuid,p_status text,p_offset integer) returns jsonb
language sql stable security invoker set search_path='' as $$ select pothead_private.preview_kitchen(p_drop,p_slot,p_status,p_offset); $$;
revoke all on function pothead_private.preview_kitchen(uuid,uuid,text,integer),public.pothead_preview_kitchen(uuid,uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function pothead_private.preview_kitchen(uuid,uuid,text,integer),public.pothead_preview_kitchen(uuid,uuid,text,integer) to authenticated;
commit;
