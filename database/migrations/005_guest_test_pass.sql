-- PH-015 guest acceptance, capability-scoped demo only. No live public ordering.
begin;
create table pothead_private.guest_passes(
 digest text primary key check(digest ~ '^[a-f0-9]{64}$'),
 order_key uuid not null unique default gen_random_uuid(),
 expires_at timestamptz not null,
 order_id uuid unique references pothead_private.orders(id) on delete restrict,
 created_at timestamptz not null default now()
);
alter table pothead_private.guest_passes enable row level security;
revoke all on pothead_private.guest_passes from public,anon,authenticated,service_role;
create function pothead_private.issue_guest_pass() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare code text; expiry timestamptz:=clock_timestamp()+interval '24 hours';
begin
 perform pothead_private.preview_require_owner();
 perform pg_advisory_xact_lock(hashtextextended('pothead-guest-pass-issue',0));
 if (select count(*) from pothead_private.guest_passes where expires_at>clock_timestamp() and order_id is null)>=20 then raise exception 'PH_PASS_LIMIT'; end if;
 code:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 insert into pothead_private.guest_passes(digest,expires_at) values(encode(sha256(convert_to(code,'UTF8')),'hex'),expiry);
 return jsonb_build_object('code',code,'expires_at',expiry);
end $$;
create function pothead_private.require_guest_pass(p_code text) returns text
language plpgsql stable security invoker set search_path='' as $$
declare h text;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED'; end if;
 if p_code is null or p_code !~ '^[a-f0-9]{64}$' then raise exception 'PH_INVALID_PASS'; end if;
 h:=encode(sha256(convert_to(p_code,'UTF8')),'hex');
 if not exists(select 1 from pothead_private.guest_passes where digest=h and expires_at>clock_timestamp()) then raise exception 'PH_INVALID_PASS'; end if;
 return h;
end $$;
create function pothead_private.guest_catalog(p_code text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; h text; receipt jsonb;
begin
 h:=pothead_private.require_guest_pass(p_code);
 select jsonb_build_object('order_id',o.id,'quantity',o.quantity_potatoes,'subtotal_cents',o.subtotal_cents,'status',o.status,'mode','demo') into receipt
 from pothead_private.guest_passes g join pothead_private.orders o on o.id=g.order_id where g.digest=h;
 if receipt is not null then return jsonb_build_object('drops','[]'::jsonb,'receipt',receipt); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',d.id,'label',d.label,'status',d.status,'capacity',d.capacity_potatoes,
 'remaining',greatest(0,d.capacity_potatoes-(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.drop_id=d.id and o.status<>'cancelled')),
 'slots',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'starts_at',s.starts_at,'ends_at',s.ends_at,'remaining',greatest(0,s.capacity_potatoes-(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.pickup_slot_id=s.id and o.status<>'cancelled'))) order by s.starts_at),'[]'::jsonb) from pothead_private.pickup_slots s where s.drop_id=d.id),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'price_cents',di.price_cents,'remaining',greatest(0,di.capacity_potatoes-(select coalesce(sum(ol.quantity_potatoes),0) from pothead_private.order_lines ol join pothead_private.orders o on o.id=ol.order_id where ol.drop_id=d.id and ol.menu_item_id=m.id and o.status<>'cancelled'))) order by m.sort_order),'[]'::jsonb) from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id where di.drop_id=d.id and m.active)
 ) order by d.pickup_start_at),'[]'::jsonb) into result
 from (select d.* from pothead_private.drops d join pothead_private.locations l on l.id=d.location_id where d.status='published' and l.active and now()>=d.sales_open_at and now()<d.sales_close_at order by d.pickup_start_at limit 20) d;

 return jsonb_build_object('drops',result,'receipt',null);
end $$;
create function pothead_private.guest_place(p_code text,p_drop uuid,p_slot uuid,p_lines jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare h text; g pothead_private.guest_passes%rowtype; result jsonb; oid uuid;
begin
 h:=pothead_private.require_guest_pass(p_code);
 select * into g from pothead_private.guest_passes where digest=h for update;
 if not found or g.expires_at<=clock_timestamp() then raise exception 'PH_INVALID_PASS'; end if;
 if g.order_id is null and exists(select 1 from pothead_private.orders where idempotency_key=g.order_key) then raise exception 'PH_INVALID_PASS'; end if;
 result:=pothead_private.place_demo_order(p_drop,p_slot,g.order_key,p_lines);
 oid:=(result->>'order_id')::uuid;
 if g.order_id is not null and g.order_id<>oid then raise exception 'PH_INVALID_PASS'; end if;
 update pothead_private.guest_passes set order_id=oid where digest=h and order_id is null;
 return result;
end $$;
create function public.pothead_preview_issue_guest_pass() returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.issue_guest_pass(); $$;
create function public.pothead_guest_catalog(p_code text) returns jsonb language sql stable security invoker set search_path='' as $$ select pothead_private.guest_catalog(p_code); $$;
create function public.pothead_guest_place(p_code text,p_drop uuid,p_slot uuid,p_lines jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.guest_place(p_code,p_drop,p_slot,p_lines); $$;
revoke all on function pothead_private.issue_guest_pass(),pothead_private.require_guest_pass(text),pothead_private.guest_catalog(text),pothead_private.guest_place(text,uuid,uuid,jsonb),public.pothead_preview_issue_guest_pass(),public.pothead_guest_catalog(text),public.pothead_guest_place(text,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.issue_guest_pass(),public.pothead_preview_issue_guest_pass() to authenticated;
-- anon has only capability-gated functions, no table grants or raw order engine.
grant usage on schema pothead_private to anon;
grant execute on function pothead_private.guest_catalog(text),pothead_private.guest_place(text,uuid,uuid,jsonb),public.pothead_guest_catalog(text),public.pothead_guest_place(text,uuid,uuid,jsonb) to anon;
commit;
