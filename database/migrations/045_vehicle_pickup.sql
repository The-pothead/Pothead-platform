-- PH-042A: current vehicle override, immutable original checkout and owner-only lookup.
begin;
alter table pothead_private.commerce_control add column pickup_vehicle_enabled boolean not null default false;
create table pothead_private.pickup_vehicle_revisions(
 hold_id uuid not null references pothead_private.checkout_contacts(hold_id) on delete restrict,
 revision integer not null check(revision between 1 and 50),
 vehicle_make text not null check(length(vehicle_make) between 1 and 60 and vehicle_make=btrim(vehicle_make) and vehicle_make !~ '[[:cntrl:]]'),
 vehicle_model text not null check(length(vehicle_model) between 1 and 60 and vehicle_model=btrim(vehicle_model) and vehicle_model !~ '[[:cntrl:]]'),
 vehicle_color text not null check(length(vehicle_color) between 1 and 40 and vehicle_color=btrim(vehicle_color) and vehicle_color !~ '[[:cntrl:]]'),
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(hold_id,revision)
);
alter table pothead_private.pickup_vehicle_revisions enable row level security;
revoke all on pothead_private.pickup_vehicle_revisions from public,anon,authenticated,service_role;
create function pothead_private.pickup_contact(p_order uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('first_name',c.first_name,'last_name',c.last_name,'phone',c.phone,'vehicle_make',coalesce(v.vehicle_make,c.vehicle_make),'vehicle_model',coalesce(v.vehicle_model,c.vehicle_model),'vehicle_color',coalesce(v.vehicle_color,c.vehicle_color),'vehicle_revision',coalesce(v.revision,0))
 from pothead_private.orders o join pothead_private.payment_holds h on h.converted_order_id=o.id and h.state='converted'
 join pothead_private.checkout_contacts c on c.hold_id=h.id
 left join lateral(select * from pothead_private.pickup_vehicle_revisions where hold_id=h.id order by revision desc limit 1)v on true
 where o.id=p_order and o.status in ('confirmed','preparing','ready') and o.mode='stripe_test';
$$;
create function pothead_private.guest_pickup_vehicle(p_code text,p_action text,p_revision integer,p_vehicle jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare g pothead_private.guest_passes%rowtype;h pothead_private.payment_holds%rowtype;o pothead_private.orders%rowtype;c jsonb;v jsonb;k text;n integer;
begin
 if current_setting('transaction_isolation')<>'read committed' or not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and pickup_vehicle_enabled) then raise exception 'PH_PICKUP_UNAVAILABLE';end if;
 if p_code is null or p_code !~ '^[a-f0-9]{64}$' or p_action is null or p_action not in ('status','update') then raise exception 'PH_INVALID_PASS';end if;
 select * into g from pothead_private.guest_passes where digest=encode(sha256(convert_to(p_code,'UTF8')),'hex') for update;
 if not found or g.order_id is not null or clock_timestamp()>g.expires_at+interval '7 days' then raise exception 'PH_INVALID_PASS';end if;
 select * into h from pothead_private.payment_holds where id=g.order_key and state='converted';
 if not found then raise exception 'PH_PICKUP_UNAVAILABLE';end if;
 -- Fulfillment and vehicle changes serialize on the same order row.
 select * into o from pothead_private.orders where id=h.converted_order_id and mode='stripe_test' for update;
 if not found or o.status not in ('confirmed','preparing','ready') then raise exception 'PH_PICKUP_UNAVAILABLE';end if;
 c:=pothead_private.pickup_contact(o.id);
 if c is null then raise exception 'PH_PICKUP_UNAVAILABLE';end if;
 n:=(c->>'vehicle_revision')::integer;
 v:=jsonb_build_object('vehicleMake',c->>'vehicle_make','vehicleModel',c->>'vehicle_model','vehicleColor',c->>'vehicle_color');
 if p_action='status' then
  if p_revision is not null or p_vehicle is not null then raise exception 'PH_INVALID_VEHICLE';end if;
  return jsonb_build_object('revision',n,'vehicle',v);
 end if;
 if p_revision is null or p_revision not between 0 and 50 or p_vehicle is null or jsonb_typeof(p_vehicle)<>'object' or pg_column_size(p_vehicle)>2048 or (select count(*) from jsonb_object_keys(p_vehicle))<>3 or not(p_vehicle ?& array['vehicleMake','vehicleModel','vehicleColor']) then raise exception 'PH_INVALID_VEHICLE';end if;
 foreach k in array array['vehicleMake','vehicleModel','vehicleColor'] loop
  if jsonb_typeof(p_vehicle->k)<>'string' or p_vehicle->>k is distinct from btrim(p_vehicle->>k) or p_vehicle->>k ~ '[[:cntrl:]]' or length(p_vehicle->>k) not between 1 and (case when k='vehicleColor' then 40 else 60 end) or strpos(p_vehicle->>k,chr(8232))>0 or strpos(p_vehicle->>k,chr(8233))>0 then raise exception 'PH_INVALID_VEHICLE';end if;
 end loop;
 if p_vehicle=v and (p_revision=n or p_revision=n-1) then return jsonb_build_object('revision',n,'vehicle',v);end if;
 if p_revision<>n then raise exception 'PH_VEHICLE_CONFLICT';end if;
 if n>=50 then raise exception 'PH_VEHICLE_LIMIT';end if;
 insert into pothead_private.pickup_vehicle_revisions(hold_id,revision,vehicle_make,vehicle_model,vehicle_color) values(h.id,n+1,p_vehicle->>'vehicleMake',p_vehicle->>'vehicleModel',p_vehicle->>'vehicleColor');
 return jsonb_build_object('revision',n+1,'vehicle',p_vehicle);
end $$;
create function public.pothead_guest_pickup_vehicle(p_code text,p_action text,p_revision integer,p_vehicle jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.guest_pickup_vehicle(p_code,p_action,p_revision,p_vehicle); $$;
create function pothead_private.preview_pickup_search(p_drop uuid,p_slot uuid,p_query text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or not exists(select 1 from pothead_private.drops where id=p_drop) or p_query is null or length(btrim(p_query)) not between 1 and 160 or p_query ~ '[[:cntrl:]]' or (p_slot is not null and not exists(select 1 from pothead_private.pickup_slots where id=p_slot and drop_id=p_drop)) then raise exception 'PH_INVALID_PICKUP_FILTER';end if;
 with scope as materialized (
 select o.id,o.mode,o.status,o.quantity_potatoes as quantity,s.starts_at,s.ends_at,o.created_at,pothead_private.pickup_contact(o.id) as pickup_contact
 from pothead_private.orders o join pothead_private.pickup_slots s on s.id=o.pickup_slot_id
 where o.drop_id=p_drop and o.mode in ('demo','stripe_test') and o.status in ('confirmed','preparing','ready') and (p_slot is null or o.pickup_slot_id=p_slot)
 ), matches as materialized (
 select * from scope a where not exists(select 1 from regexp_split_to_table(lower(btrim(p_query)),'[[:space:]]+') term where strpos(lower(concat_ws(' ',a.id::text,a.pickup_contact->>'first_name',a.pickup_contact->>'last_name',a.pickup_contact->>'vehicle_color',a.pickup_contact->>'vehicle_make',a.pickup_contact->>'vehicle_model')),term)=0)
 ), page as (select * from matches order by starts_at,created_at,id limit 50)
 select jsonb_build_object('total',(select count(*) from matches),'queue',(select coalesce(jsonb_agg((to_jsonb(p)-'created_at')||jsonb_build_object('items',(select coalesce(jsonb_agg(jsonb_build_object('name',l.menu_name_snapshot,'quantity',l.quantity_potatoes) order by l.menu_item_id),'[]'::jsonb) from pothead_private.order_lines l where l.order_id=p.id)) order by p.starts_at,p.created_at,p.id),'[]'::jsonb) from page p)) into r;
 return r;
end $$;
create function public.pothead_preview_pickup_search(p_drop uuid,p_slot uuid,p_query text) returns jsonb language sql stable security invoker set search_path='' as $$ select pothead_private.preview_pickup_search(p_drop,p_slot,p_query); $$;
revoke all on function pothead_private.pickup_contact(uuid),pothead_private.guest_pickup_vehicle(text,text,integer,jsonb),public.pothead_guest_pickup_vehicle(text,text,integer,jsonb),pothead_private.preview_pickup_search(uuid,uuid,text),public.pothead_preview_pickup_search(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.guest_pickup_vehicle(text,text,integer,jsonb),public.pothead_guest_pickup_vehicle(text,text,integer,jsonb) to service_role;
grant execute on function pothead_private.preview_pickup_search(uuid,uuid,text),public.pothead_preview_pickup_search(uuid,uuid,text) to authenticated;
CREATE OR REPLACE FUNCTION pothead_private.preview_kitchen(p_drop uuid, p_slot uuid, p_status text, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or not exists(select 1 from pothead_private.drops where id=p_drop) or p_status is null or p_status not in ('all','confirmed','preparing','ready','collected','cancelled') or p_offset is null or p_offset not between 0 and 1000000 then raise exception 'PH_INVALID_KITCHEN_FILTER'; end if;
 if p_slot is not null and not exists(select 1 from pothead_private.pickup_slots where id=p_slot and drop_id=p_drop) then raise exception 'PH_INVALID_KITCHEN_FILTER'; end if;
 with scoped as materialized (
  select o.* from pothead_private.orders o where o.drop_id=p_drop and o.mode in ('demo','stripe_test') and (p_slot is null or o.pickup_slot_id=p_slot)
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
 'queue',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'mode',p.mode,'status',p.status,'quantity',p.quantity_potatoes,'starts_at',p.starts_at,'ends_at',p.ends_at,
 'pickup_contact',case when p.status in ('confirmed','preparing','ready') then pothead_private.pickup_contact(p.id) else null end,
 'items',(select coalesce(jsonb_agg(jsonb_build_object('name',l.menu_name_snapshot,'quantity',l.quantity_potatoes) order by l.menu_item_id),'[]'::jsonb) from pothead_private.order_lines l where l.order_id=p.id)) order by p.starts_at,p.created_at,p.id),'[]'::jsonb) from page p)
 ) into result;
 return result;
end $function$;

commit;
