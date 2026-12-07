-- PH-041B: append-only opt-out evidence. No network or sending.
begin;
create table pothead_private.sms_order_withdrawals(
 hold_id uuid primary key references pothead_private.checkout_contacts(hold_id) on delete restrict,
 withdrawn_at timestamptz not null default clock_timestamp()
);
create table pothead_private.sms_phone_suppressions(
 phone text primary key check(phone ~ '^\+[1-9][0-9]{7,14}$'),
 provider_event_id text not null unique check(length(provider_event_id) between 1 and 200 and provider_event_id !~ '[[:cntrl:]]'),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table pothead_private.sms_order_withdrawals enable row level security;
alter table pothead_private.sms_phone_suppressions enable row level security;
revoke all on pothead_private.sms_order_withdrawals,pothead_private.sms_phone_suppressions from public,anon,authenticated,service_role;
-- Only the trusted future signed provider ingress may populate phone-wide suppression.
-- No public function or service role grant for inserting provider evidence in this phase.
create function pothead_private.sms_order_permitted(p_hold uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from pothead_private.checkout_contacts c
 where c.hold_id=p_hold and c.sms_order_opt_in and c.sms_consent_version=1
 and not exists(select 1 from pothead_private.sms_order_withdrawals w where w.hold_id=c.hold_id)
 and not exists(select 1 from pothead_private.sms_phone_suppressions s where s.phone=c.phone));
$$;
revoke all on function pothead_private.sms_order_permitted(uuid) from public,anon,authenticated,service_role;
create function pothead_private.guest_sms_preferences(p_code text,p_action text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare g pothead_private.guest_passes%rowtype; c pothead_private.checkout_contacts%rowtype;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_SMS_PREFERENCES_UNAVAILABLE';end if;
 if p_code is null or p_code !~ '^[a-f0-9]{64}$' or p_action is null or p_action not in ('status','withdraw') then raise exception 'PH_INVALID_PASS';end if;
 select * into g from pothead_private.guest_passes where digest=encode(sha256(convert_to(p_code,'UTF8')),'hex') for update;
 if not found or g.order_id is not null or clock_timestamp()>g.expires_at+interval '7 days' then raise exception 'PH_INVALID_PASS';end if;
 select * into c from pothead_private.checkout_contacts where hold_id=g.order_key for update;
 if not found then raise exception 'PH_INVALID_PASS';end if;
 if p_action='withdraw' and c.sms_order_opt_in then
  insert into pothead_private.sms_order_withdrawals(hold_id) values(c.hold_id) on conflict do nothing;
 end if;
 return jsonb_build_object('enabled',pothead_private.sms_order_permitted(c.hold_id));
end $$;
create function public.pothead_guest_sms_preferences(p_code text,p_action text) returns jsonb
language sql volatile security invoker set search_path='' as $$ select pothead_private.guest_sms_preferences(p_code,p_action); $$;
revoke all on function pothead_private.guest_sms_preferences(text,text),public.pothead_guest_sms_preferences(text,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.guest_sms_preferences(text,text),public.pothead_guest_sms_preferences(text,text) to service_role;
commit;
