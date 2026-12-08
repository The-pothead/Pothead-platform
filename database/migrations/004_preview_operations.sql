-- PH-015: owner-only test harness. No public guest mutation permission.
begin;
create index drop_items_menu_fk_idx on pothead_private.drop_items(menu_item_id);
create index order_lines_order_drop_fk_idx on pothead_private.order_lines(order_id,drop_id);
create index order_status_events_actor_fk_idx on pothead_private.order_status_events(actor_user_id);
-- Explicitly isolated fixture marker, EMPTY unless provisioned on Pothead-preview.
create table pothead_private.preview_gate (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
alter table pothead_private.preview_gate enable row level security;
revoke all on pothead_private.preview_gate from public,anon,authenticated,service_role;

create function pothead_private.preview_require_owner()
returns void language plpgsql security invoker set search_path=''
as $$ begin
 if auth.uid() is null or not pothead_private.owner_session() then raise exception 'PH_OWNER_REQUIRED'; end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED'; end if;
end $$;
-- Private definers enforce membership inside every call. Only bounded, fictional data.
create function pothead_private.preview_catalog()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare result jsonb;
begin
 perform pothead_private.preview_require_owner();
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',d.id,'label',d.label,'status',d.status,'capacity',d.capacity_potatoes,
 'remaining',greatest(0,d.capacity_potatoes-(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.drop_id=d.id and o.status<>'cancelled')),
 'slots',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'starts_at',s.starts_at,'ends_at',s.ends_at,'remaining',greatest(0,s.capacity_potatoes-(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.pickup_slot_id=s.id and o.status<>'cancelled'))) order by s.starts_at),'[]'::jsonb) from pothead_private.pickup_slots s where s.drop_id=d.id),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'price_cents',di.price_cents,'remaining',greatest(0,di.capacity_potatoes-(select coalesce(sum(ol.quantity_potatoes),0) from pothead_private.order_lines ol join pothead_private.orders o on o.id=ol.order_id where ol.drop_id=d.id and ol.menu_item_id=m.id and o.status<>'cancelled'))) order by m.sort_order),'[]'::jsonb) from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id where di.drop_id=d.id and m.active)
 ) order by d.pickup_start_at),'[]'::jsonb) into result
 from (select * from pothead_private.drops order by pickup_start_at desc limit 20) d;
 return result;
end $$;
create function pothead_private.preview_queue()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare result jsonb;
begin
 perform pothead_private.preview_require_owner();
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'drop',d.label,'status',o.status,'quantity',o.quantity_potatoes,'subtotal_cents',o.subtotal_cents,'pickup',s.starts_at,
 'items',(select coalesce(jsonb_agg(jsonb_build_object('name',l.menu_name_snapshot,'quantity',l.quantity_potatoes) order by l.menu_item_id),'[]'::jsonb) from pothead_private.order_lines l where l.order_id=o.id),
 'requirements',(select coalesce(jsonb_agg(jsonb_build_object('name',r.name_snapshot,'quantity',r.quantity_base,'unit',r.unit_snapshot,'state',r.state) order by r.name_snapshot),'[]'::jsonb) from pothead_private.order_inventory_requirements r where r.order_id=o.id)
 ) order by s.starts_at,o.created_at),'[]'::jsonb) into result
 from (select * from pothead_private.orders where mode='demo' order by created_at desc limit 100) o
 join pothead_private.drops d on d.id=o.drop_id join pothead_private.pickup_slots s on s.id=o.pickup_slot_id;
 return result;
end $$;
create function pothead_private.preview_place(p_drop uuid,p_slot uuid,p_key uuid,p_lines jsonb)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$ begin
 perform pothead_private.preview_require_owner();
 return pothead_private.place_demo_order(p_drop,p_slot,p_key,p_lines);
end $$;
create function pothead_private.preview_transition(p_order uuid,p_target text)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$ begin
 perform pothead_private.preview_require_owner();
 return pothead_private.transition_demo_order(p_order,p_target);
end $$;
-- Public wrappers remain invoker, no grants to anon or service_role.
create function public.pothead_preview_catalog() returns jsonb language sql stable security invoker set search_path='' as $$ select pothead_private.preview_catalog(); $$;
create function public.pothead_preview_queue() returns jsonb language sql stable security invoker set search_path='' as $$ select pothead_private.preview_queue(); $$;
create function public.pothead_preview_place(p_drop uuid,p_slot uuid,p_key uuid,p_lines jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_place(p_drop,p_slot,p_key,p_lines); $$;
create function public.pothead_preview_transition(p_order uuid,p_target text) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_transition(p_order,p_target); $$;
revoke all on function pothead_private.preview_require_owner(),pothead_private.preview_catalog(),pothead_private.preview_queue(),pothead_private.preview_place(uuid,uuid,uuid,jsonb),pothead_private.preview_transition(uuid,text),public.pothead_preview_catalog(),public.pothead_preview_queue(),public.pothead_preview_place(uuid,uuid,uuid,jsonb),public.pothead_preview_transition(uuid,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.preview_catalog(),pothead_private.preview_queue(),pothead_private.preview_place(uuid,uuid,uuid,jsonb),pothead_private.preview_transition(uuid,text),public.pothead_preview_catalog(),public.pothead_preview_queue(),public.pothead_preview_place(uuid,uuid,uuid,jsonb),public.pothead_preview_transition(uuid,text) to authenticated;
commit;
