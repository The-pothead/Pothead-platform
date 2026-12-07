-- PH-040B: guest contact and vehicle binding, no mail or SMS sending.
begin;
create table pothead_private.checkout_contacts(
 hold_id uuid primary key references pothead_private.payment_holds(id) on delete restrict,
 first_name text not null check(length(first_name) between 1 and 80 and first_name=btrim(first_name) and first_name !~ '[[:cntrl:]]'),
 last_name text not null check(length(last_name)<=80 and last_name=btrim(last_name) and last_name !~ '[[:cntrl:]]'),
 email text not null check(length(email) between 3 and 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[A-Za-z]{2,63}$' and email !~ '[[:cntrl:]]'),
 phone text not null check(phone ~ '^\+[1-9][0-9]{7,14}$'),
 vehicle_make text not null check(length(vehicle_make) between 1 and 60 and vehicle_make=btrim(vehicle_make) and vehicle_make !~ '[[:cntrl:]]'),
 vehicle_model text not null check(length(vehicle_model) between 1 and 60 and vehicle_model=btrim(vehicle_model) and vehicle_model !~ '[[:cntrl:]]'),
 vehicle_color text not null check(length(vehicle_color) between 1 and 40 and vehicle_color=btrim(vehicle_color) and vehicle_color !~ '[[:cntrl:]]'),
 email_marketing_opt_in boolean not null default false,
 consent_version integer not null default 1 check(consent_version=1),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table pothead_private.checkout_contacts enable row level security;
revoke all on pothead_private.checkout_contacts from public,anon,authenticated,service_role;
create function pothead_private.paid_guest_contact_reserve(p_code text,p_drop uuid,p_slot uuid,p_lines jsonb,p_contact jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare g pothead_private.guest_passes%rowtype; prior pothead_private.checkout_contacts%rowtype; q jsonb; k text;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and checkout_enabled and worker_enabled) then raise exception 'PH_CHECKOUT_DISABLED';end if;
 if p_code is null or p_code !~ '^[a-f0-9]{64}$' then raise exception 'PH_INVALID_PASS';end if;
 select * into g from pothead_private.guest_passes where digest=encode(sha256(convert_to(p_code,'UTF8')),'hex') for update;
 if not found or g.order_id is not null or g.expires_at<=clock_timestamp() or exists(select 1 from pothead_private.orders where idempotency_key=g.order_key) then raise exception 'PH_INVALID_PASS';end if;
 if p_contact is null or jsonb_typeof(p_contact)<>'object' or pg_column_size(p_contact)>4096 or (select count(*) from jsonb_object_keys(p_contact))<>8 or not(p_contact ?& array['firstName','lastName','email','phone','vehicleMake','vehicleModel','vehicleColor','emailMarketingOptIn']) or jsonb_typeof(p_contact->'emailMarketingOptIn')<>'boolean' then raise exception 'PH_INVALID_CONTACT';end if;
 foreach k in array array['firstName','lastName','email','phone','vehicleMake','vehicleModel','vehicleColor'] loop
  if jsonb_typeof(p_contact->k)<>'string' or p_contact->>k is distinct from btrim(p_contact->>k) or p_contact->>k ~ '[[:cntrl:]]' or (k<>'lastName' and length(p_contact->>k)=0) then raise exception 'PH_INVALID_CONTACT';end if;
 end loop;
 if length(p_contact->>'firstName')>80 or length(p_contact->>'lastName')>80 or length(p_contact->>'email')>254 or length(split_part(p_contact->>'email','@',1))>64 or p_contact->>'email' !~ '^[A-Za-z0-9.!#$%&''*+/=?^_{}|~-]+@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$' or p_contact->>'email' like '%..%' or p_contact->>'email' like '.%' or p_contact->>'email' like '%.@%' or p_contact->>'phone' !~ '^\+[1-9][0-9]{7,14}$' or length(p_contact->>'vehicleMake')>60 or length(p_contact->>'vehicleModel')>60 or length(p_contact->>'vehicleColor')>40 then raise exception 'PH_INVALID_CONTACT';end if;
 select * into prior from pothead_private.checkout_contacts where hold_id=g.order_key;
 if found then
  if jsonb_build_object('firstName',prior.first_name,'lastName',prior.last_name,'email',prior.email,'phone',prior.phone,'vehicleMake',prior.vehicle_make,'vehicleModel',prior.vehicle_model,'vehicleColor',prior.vehicle_color,'emailMarketingOptIn',prior.email_marketing_opt_in) is distinct from p_contact then raise exception 'PH_CONTACT_CONFLICT';end if;
 elsif exists(select 1 from pothead_private.payment_holds where id=g.order_key) then raise exception 'PH_CONTACT_CONFLICT';end if;
 q:=pothead_private.reserve_test_payment(p_drop,p_slot,g.order_key,p_lines);
 insert into pothead_private.checkout_contacts(hold_id,first_name,last_name,email,phone,vehicle_make,vehicle_model,vehicle_color,email_marketing_opt_in)
 values(g.order_key,p_contact->>'firstName',p_contact->>'lastName',p_contact->>'email',p_contact->>'phone',p_contact->>'vehicleMake',p_contact->>'vehicleModel',p_contact->>'vehicleColor',(p_contact->>'emailMarketingOptIn')::boolean) on conflict(hold_id) do nothing;
 return q;
end $$;
create function public.pothead_paid_guest_contact_reserve(p_code text,p_drop uuid,p_slot uuid,p_lines jsonb,p_contact jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$ select pothead_private.paid_guest_contact_reserve(p_code,p_drop,p_slot,p_lines,p_contact); $$;
revoke all on function pothead_private.paid_guest_contact_reserve(text,uuid,uuid,jsonb,jsonb),public.pothead_paid_guest_contact_reserve(text,uuid,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.paid_guest_contact_reserve(text,uuid,uuid,jsonb,jsonb),public.pothead_paid_guest_contact_reserve(text,uuid,uuid,jsonb,jsonb) to service_role;
-- Older preview deployments cannot bypass contact capture. Status and resume remain unchanged.
create or replace function pothead_private.paid_guest_worker(p_code text,p_action text,p_drop uuid,p_slot uuid,p_lines jsonb) returns jsonb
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
  raise exception 'PH_CONTACT_REQUIRED';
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

commit;
