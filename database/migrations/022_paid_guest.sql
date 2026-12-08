-- PH-033E3: one paid sandbox reservation per existing guest pass. No raw anonymous commerce grants.
begin;
create or replace function pothead_private.guest_place(p_code text,p_drop uuid,p_slot uuid,p_lines jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare h text; g pothead_private.guest_passes%rowtype; result jsonb; oid uuid;
begin
 h:=pothead_private.require_guest_pass(p_code);
 select * into g from pothead_private.guest_passes where digest=h for update;
 if not found or g.expires_at<=clock_timestamp() then raise exception 'PH_INVALID_PASS'; end if;
 if exists(select 1 from pothead_private.payment_holds where id=g.order_key) then raise exception 'PH_INVALID_PASS'; end if;
 if g.order_id is null and exists(select 1 from pothead_private.orders where idempotency_key=g.order_key) then raise exception 'PH_INVALID_PASS'; end if;
 result:=pothead_private.place_demo_order(p_drop,p_slot,g.order_key,p_lines);
 oid:=(result->>'order_id')::uuid;
 if g.order_id is not null and g.order_id<>oid then raise exception 'PH_INVALID_PASS'; end if;
 update pothead_private.guest_passes set order_id=oid where digest=h and order_id is null;
 return result;
end $$;

create function pothead_private.paid_guest_worker(p_code text,p_action text,p_drop uuid,p_slot uuid,p_lines jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare g pothead_private.guest_passes%rowtype; h pothead_private.payment_holds%rowtype; dig text; result jsonb;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and checkout_enabled and worker_enabled) then raise exception 'PH_CHECKOUT_DISABLED';end if;
 if p_code is null or p_code !~ '^[a-f0-9]{64}$' or p_action is null or p_action not in ('catalog','reserve','resume','status') then raise exception 'PH_INVALID_PASS';end if;
 dig:=encode(sha256(convert_to(p_code,'UTF8')),'hex');
 select * into g from pothead_private.guest_passes where digest=dig for update;
 if not found or g.order_id is not null or exists(select 1 from pothead_private.orders where idempotency_key=g.order_key) then raise exception 'PH_INVALID_PASS';end if;
 select * into h from pothead_private.payment_holds where id=g.order_key;
 if g.expires_at<=clock_timestamp() and (h.id is null or p_action='reserve' or clock_timestamp()>g.expires_at+interval '7 days') then raise exception 'PH_INVALID_PASS';end if;
 if p_action='reserve' then
  return pothead_private.reserve_test_payment(p_drop,p_slot,g.order_key,p_lines);
 end if;
 if p_drop is not null or p_slot is not null or p_lines is not null then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 if p_action='resume' then
  if h.id is null then raise exception 'PH_INVALID_PASS';end if;
  return pothead_private.hold_quote(h.id);
 elsif p_action='status' then
  return jsonb_build_object('reservationId',h.id);
 end if;
 if h.id is not null then return jsonb_build_object('reservationId',h.id,'drops','[]'::jsonb);end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'label',d.label,'status',d.status,
 'remaining',greatest(0,d.capacity_potatoes-(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.drop_id=d.id and o.status<>'cancelled')-pothead_private.held_capacity(d.id,null,null)),
 'slots',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'starts_at',s.starts_at,'remaining',greatest(0,s.capacity_potatoes-(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.pickup_slot_id=s.id and o.status<>'cancelled')-pothead_private.held_capacity(d.id,s.id,null))) order by s.starts_at),'[]'::jsonb) from pothead_private.pickup_slots s where s.drop_id=d.id and s.starts_at>=clock_timestamp()+interval '35 minutes'),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'price_cents',di.price_cents,'remaining',greatest(0,di.capacity_potatoes-(select coalesce(sum(ol.quantity_potatoes),0) from pothead_private.order_lines ol join pothead_private.orders o on o.id=ol.order_id where ol.drop_id=d.id and ol.menu_item_id=m.id and o.status<>'cancelled')-pothead_private.held_capacity(d.id,null,m.id))) order by m.sort_order),'[]'::jsonb) from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id join pothead_private.recipe_versions v on v.id=di.recipe_version_id where di.drop_id=d.id and m.active and v.status='published')
 ) order by d.pickup_start_at),'[]'::jsonb) into result
 from (select d.* from pothead_private.drops d join pothead_private.locations l on l.id=d.location_id where d.status='published' and l.active and d.sales_open_at<=clock_timestamp() and d.sales_close_at>=clock_timestamp()+interval '35 minutes' order by d.pickup_start_at limit 20) d;
 return jsonb_build_object('reservationId',null,'drops',result);
end $$;
create function public.pothead_paid_guest_worker(p_code text,p_action text,p_drop uuid,p_slot uuid,p_lines jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.paid_guest_worker(p_code,p_action,p_drop,p_slot,p_lines); $$;
revoke all on function pothead_private.paid_guest_worker(text,text,uuid,uuid,jsonb),public.pothead_paid_guest_worker(text,text,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.paid_guest_worker(text,text,uuid,uuid,jsonb),public.pothead_paid_guest_worker(text,text,uuid,uuid,jsonb) to service_role;
commit;
