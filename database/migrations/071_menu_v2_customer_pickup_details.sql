-- PH-051H: minimal pickup details scoped to a customer reservation.
-- Preview test data only. No contact notifications or payment-provider PII transfer.
begin;
create table pothead_private.menu_v2_customer_pickup_details(
 reservation_id uuid primary key references pothead_private.menu_v2_customer_reservations(id),
 pickup_name text not null check(char_length(pickup_name) between 1 and 80 and pickup_name=btrim(pickup_name) and pickup_name !~ '[[:cntrl:]]'),
 phone text not null check(phone ~ '^[+]1[2-9][0-9]{9}$'),
 vehicle_color text not null check(char_length(vehicle_color) between 1 and 30 and vehicle_color=btrim(vehicle_color) and vehicle_color !~ '[[:cntrl:]]'),
 vehicle_make text not null check(char_length(vehicle_make) between 1 and 40 and vehicle_make=btrim(vehicle_make) and vehicle_make !~ '[[:cntrl:]]'),
 vehicle_model text not null check(char_length(vehicle_model) between 1 and 50 and vehicle_model=btrim(vehicle_model) and vehicle_model !~ '[[:cntrl:]]'),
 updated_at timestamptz not null default clock_timestamp()
);
alter table pothead_private.menu_v2_customer_pickup_details enable row level security;
revoke all on pothead_private.menu_v2_customer_pickup_details from public,anon,authenticated,service_role;
create function pothead_private.menu_v2_customer_pickup_worker(p_action text,p_session uuid,p_digest text,p_id uuid,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;d pothead_private.menu_v2_customer_pickup_details%rowtype;v text;name text;phone_number text;color text;make text;model text;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 a:=pothead_private.menu_v2_customer_payment_owner(p_session,p_digest,p_id);
 if p_action='read' then
  if p_payload is not null then raise exception 'PH_INVALID_PICKUP_DETAILS';end if;
  select * into d from pothead_private.menu_v2_customer_pickup_details where reservation_id=p_id;
  if not found then return null;end if;
 elsif p_action='save' then
  if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>2048 or not(p_payload ?& array['name','phone','color','make','model']) or (select count(*) from jsonb_object_keys(p_payload))<>5 then raise exception 'PH_INVALID_PICKUP_DETAILS';end if;
  foreach v in array array['name','phone','color','make','model'] loop
   if jsonb_typeof(p_payload->v) is distinct from 'string' then raise exception 'PH_INVALID_PICKUP_DETAILS';end if;
  end loop;
  name:=p_payload->>'name';phone_number:=p_payload->>'phone';color:=p_payload->>'color';make:=p_payload->>'make';model:=p_payload->>'model';
  if char_length(name) not between 1 and 80 or char_length(color) not between 1 and 30 or char_length(make) not between 1 and 40 or char_length(model) not between 1 and 50 or name<>btrim(name) or color<>btrim(color) or make<>btrim(make) or model<>btrim(model) or concat(name,color,make,model) ~ '[[:cntrl:]]' or phone_number !~ '^[+]1[2-9][0-9]{9}$' then raise exception 'PH_INVALID_PICKUP_DETAILS';end if;
  select * into d from pothead_private.menu_v2_customer_pickup_details where reservation_id=p_id;
  if found and (d.pickup_name,d.phone,d.vehicle_color,d.vehicle_make,d.vehicle_model) is not distinct from (name,phone_number,color,make,model) then
   return jsonb_build_object('name',d.pickup_name,'phone',d.phone,'color',d.vehicle_color,'make',d.vehicle_make,'model',d.vehicle_model);
  end if;
  if a.state<>'held' or exists(select 1 from pothead_private.menu_v2_customer_payment_quotes where reservation_id=p_id) then raise exception 'PH_PICKUP_DETAILS_LOCKED';end if;
  if not exists(select 1 from pothead_private.menu_v2_customer_control where enabled) then raise exception 'PH_V2_CUSTOMER_DISABLED';end if;
  insert into pothead_private.menu_v2_customer_pickup_details(reservation_id,pickup_name,phone,vehicle_color,vehicle_make,vehicle_model)
  values(p_id,name,phone_number,color,make,model)
  on conflict(reservation_id) do update set pickup_name=excluded.pickup_name,phone=excluded.phone,vehicle_color=excluded.vehicle_color,vehicle_make=excluded.vehicle_make,vehicle_model=excluded.vehicle_model,updated_at=clock_timestamp()
  returning * into d;
 else raise exception 'PH_INVALID_PICKUP_DETAILS';end if;
 return jsonb_build_object('name',d.pickup_name,'phone',d.phone,'color',d.vehicle_color,'make',d.vehicle_make,'model',d.vehicle_model);
end $$;
create function public.pothead_menu_v2_customer_pickup_worker(p_action text,p_session uuid,p_digest text,p_id uuid,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_pickup_worker(p_action,p_session,p_digest,p_id,p_payload);$$;
revoke all on function pothead_private.menu_v2_customer_pickup_worker(text,uuid,text,uuid,jsonb),public.pothead_menu_v2_customer_pickup_worker(text,uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_pickup_worker(text,uuid,text,uuid,jsonb),public.pothead_menu_v2_customer_pickup_worker(text,uuid,text,uuid,jsonb) to service_role;
-- Gate customer-facing payment stage/begin on saved pickup details, under the same reservation lock.
create or replace function pothead_private.menu_v2_customer_payment_worker(p_action text,p_session uuid,p_digest text,p_id uuid,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 if p_action is null or p_action not in ('read','stage','begin','cancel') then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 if p_action in ('stage','begin') then
  perform pothead_private.menu_v2_customer_payment_owner(p_session,p_digest,p_id);
  if not exists(select 1 from pothead_private.menu_v2_customer_pickup_details where reservation_id=p_id) then raise exception 'PH_PICKUP_DETAILS_REQUIRED';end if;
 end if;
 if p_action='stage' then
  if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>140000 or not(p_payload ?& array['amounts','origin']) or (select count(*) from jsonb_object_keys(p_payload))<>2 or p_payload->>'origin' is distinct from 'https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app' then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
  return pothead_private.menu_v2_customer_stage_payment(p_session,p_digest,p_id,p_payload->'amounts',p_payload->>'origin');
 end if;
 if p_payload is not null then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 if p_action='begin' then return pothead_private.menu_v2_customer_begin_payment(p_session,p_digest,p_id);end if;
 if p_action='cancel' then return pothead_private.menu_v2_customer_cancel_unsent(p_session,p_digest,p_id);end if;
 perform pothead_private.menu_v2_customer_payment_owner(p_session,p_digest,p_id);
 return pothead_private.menu_v2_customer_payment_read(p_id);
end $$;

commit;
