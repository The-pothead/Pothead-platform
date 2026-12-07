-- PH-041A: explicit order-specific SMS consent evidence; no SMS provider, no sending.
begin;
alter table pothead_private.checkout_contacts
 add column sms_order_opt_in boolean not null default false,
 add column sms_consent_version integer,
 add constraint checkout_contacts_sms_consent_check check((sms_order_opt_in and sms_consent_version is not null and sms_consent_version=1) or (not sms_order_opt_in and sms_consent_version is null));
alter table pothead_private.commerce_control add column sms_test_send_enabled boolean not null default false check(not sms_test_send_enabled);
comment on column pothead_private.checkout_contacts.sms_consent_version is 'Version 1: optional preview order-status SMS consent, order-specific, not marketing; recorded_at is evidence timestamp. No real text delivery authorized by this field.';
create or replace function pothead_private.paid_guest_contact_reserve(p_code text,p_drop uuid,p_slot uuid,p_lines jsonb,p_contact jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare g pothead_private.guest_passes%rowtype; prior pothead_private.checkout_contacts%rowtype; q jsonb; k text;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and checkout_enabled and worker_enabled) then raise exception 'PH_CHECKOUT_DISABLED';end if;
 if p_code is null or p_code !~ '^[a-f0-9]{64}$' then raise exception 'PH_INVALID_PASS';end if;
 select * into g from pothead_private.guest_passes where digest=encode(sha256(convert_to(p_code,'UTF8')),'hex') for update;
 if not found or g.order_id is not null or g.expires_at<=clock_timestamp() or exists(select 1 from pothead_private.orders where idempotency_key=g.order_key) then raise exception 'PH_INVALID_PASS';end if;
 -- Older preview clients omit SMS consent; absence never implies permission.
 if jsonb_typeof(p_contact)='object' and not(p_contact?'smsOrderOptIn') then
  p_contact:=p_contact||'{"smsOrderOptIn":false}'::jsonb;
 end if;
 if p_contact is null or jsonb_typeof(p_contact)<>'object' or pg_column_size(p_contact)>4096 or (select count(*) from jsonb_object_keys(p_contact))<>9 or not(p_contact ?& array['firstName','lastName','email','phone','vehicleMake','vehicleModel','vehicleColor','emailMarketingOptIn','smsOrderOptIn']) or (jsonb_typeof(p_contact->'emailMarketingOptIn')<>'boolean' or jsonb_typeof(p_contact->'smsOrderOptIn')<>'boolean') then raise exception 'PH_INVALID_CONTACT';end if;
 foreach k in array array['firstName','lastName','email','phone','vehicleMake','vehicleModel','vehicleColor'] loop
  if jsonb_typeof(p_contact->k)<>'string' or p_contact->>k is distinct from btrim(p_contact->>k) or p_contact->>k ~ '[[:cntrl:]]' or (k<>'lastName' and length(p_contact->>k)=0) then raise exception 'PH_INVALID_CONTACT';end if;
 end loop;
 if length(p_contact->>'firstName')>80 or length(p_contact->>'lastName')>80 or length(p_contact->>'email')>254 or length(split_part(p_contact->>'email','@',1))>64 or p_contact->>'email' !~ '^[A-Za-z0-9.!#$%&''*+/=?^_{}|~-]+@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$' or p_contact->>'email' like '%..%' or p_contact->>'email' like '.%' or p_contact->>'email' like '%.@%' or p_contact->>'phone' !~ '^\+[1-9][0-9]{7,14}$' or length(p_contact->>'vehicleMake')>60 or length(p_contact->>'vehicleModel')>60 or length(p_contact->>'vehicleColor')>40 then raise exception 'PH_INVALID_CONTACT';end if;
 select * into prior from pothead_private.checkout_contacts where hold_id=g.order_key;
 if found then
  if jsonb_build_object('firstName',prior.first_name,'lastName',prior.last_name,'email',prior.email,'phone',prior.phone,'vehicleMake',prior.vehicle_make,'vehicleModel',prior.vehicle_model,'vehicleColor',prior.vehicle_color,'emailMarketingOptIn',prior.email_marketing_opt_in,'smsOrderOptIn',prior.sms_order_opt_in) is distinct from p_contact then raise exception 'PH_CONTACT_CONFLICT';end if;
 elsif exists(select 1 from pothead_private.payment_holds where id=g.order_key) then raise exception 'PH_CONTACT_CONFLICT';end if;
 q:=pothead_private.reserve_test_payment(p_drop,p_slot,g.order_key,p_lines);
 insert into pothead_private.checkout_contacts(hold_id,first_name,last_name,email,phone,vehicle_make,vehicle_model,vehicle_color,email_marketing_opt_in,sms_order_opt_in,sms_consent_version)
 values(g.order_key,p_contact->>'firstName',p_contact->>'lastName',p_contact->>'email',p_contact->>'phone',p_contact->>'vehicleMake',p_contact->>'vehicleModel',p_contact->>'vehicleColor',(p_contact->>'emailMarketingOptIn')::boolean,(p_contact->>'smsOrderOptIn')::boolean,case when (p_contact->>'smsOrderOptIn')::boolean then 1 else null end) on conflict(hold_id) do nothing;
 return q;
end $$;

commit;
