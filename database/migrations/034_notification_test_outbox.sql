-- PH-040C/E: simulator-only outbox; no historical or arbitrary recipient sends.
begin;
alter table pothead_private.commerce_control add column notification_test_send_enabled boolean not null default false;
create table pothead_private.notification_test_outbox(
 intent_id uuid primary key references pothead_private.notification_intents(id) on delete restrict,
 state text not null default 'queued' check(state in ('queued','running','accepted','suppressed','review')),
 attempts integer not null default 0 check(attempts between 0 and 5),
 due_at timestamptz not null default clock_timestamp(),
 lease_token uuid unique,lease_until timestamptz,quote jsonb,
 payload jsonb,first_submit_at timestamptz,
 provider_id uuid unique,result_code text,
 check((state='running' and lease_token is not null and lease_until is not null and quote is not null) or (state<>'running' and lease_token is null and lease_until is null and quote is null)),
 check((payload is null)=(first_submit_at is null)),
 check((state='accepted')=(provider_id is not null)),
 check(result_code is null or result_code in ('accepted','suppressed','unsafe_retry','provider_retry','provider_rejected','uncertain_response','invalid_payload','stale','retry_exhausted','render_failure'))
);
alter table pothead_private.notification_test_outbox enable row level security;
revoke all on pothead_private.notification_test_outbox from public,anon,authenticated,service_role;
create index notification_test_outbox_due on pothead_private.notification_test_outbox(state,due_at);
create function pothead_private.notification_test_quote(p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select pothead_private.notification_quote(i.id) from pothead_private.notification_intents i
 join pothead_private.orders o on o.id=i.order_id and o.mode='stripe_test'
 join pothead_private.payment_holds h on h.converted_order_id=o.id and h.state='converted'
 join pothead_private.checkout_contacts c on c.hold_id=h.id and c.email='delivered@resend.dev'
 where i.id=p_id and not exists(select 1 from pothead_private.external_audit_jobs a where a.hold_id=h.id and a.review_latched)
 and (i.kind in ('refund_succeeded','order_cancelled') or not exists(select 1 from pothead_private.refund_requests r where r.order_id=o.id and r.cancel_order and r.state not in ('failed','canceled','succeeded')));
$$;
create function pothead_private.notification_test_worker(p_action text,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare j pothead_private.notification_test_outbox%rowtype;q jsonb;m jsonb;d text;code text;n integer;pid uuid;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and notification_capture_enabled and notification_test_send_enabled) then raise exception 'PH_NOTIFICATION_TEST_SEND_DISABLED';end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or pg_column_size(p_payload)>50000 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 if p_action='schedule' and p_payload='{}'::jsonb then
  insert into pothead_private.notification_test_outbox(intent_id)
  select i.id from pothead_private.notification_intents i where pothead_private.notification_test_quote(i.id) is not null and not exists(select 1 from pothead_private.notification_test_outbox x where x.intent_id=i.id)
  order by i.created_at,i.id limit 20 on conflict do nothing;
  get diagnostics n=row_count;return to_jsonb(n);
 end if;
 if p_action='claim' and p_payload='{}'::jsonb then
  select * into j from pothead_private.notification_test_outbox where (state='queued' and due_at<=clock_timestamp()) or (state='running' and lease_until<=clock_timestamp()) order by due_at,intent_id limit 1 for update skip locked;
  if not found then return null;end if;
  q:=pothead_private.notification_test_quote(j.intent_id);
  if j.attempts>=5 or (j.first_submit_at is not null and clock_timestamp()>=j.first_submit_at+interval '20 hours') or q is null then
   update pothead_private.notification_test_outbox set state=case when q is null and first_submit_at is null then 'suppressed' else 'review' end,lease_token=null,lease_until=null,quote=null,result_code=case when q is null and first_submit_at is null then 'suppressed' else 'retry_exhausted' end where intent_id=j.intent_id;
   return null;
  end if;
  update pothead_private.notification_test_outbox set state='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '90 seconds',due_at=clock_timestamp()+interval '90 seconds',quote=q where intent_id=j.intent_id returning * into j;
  return jsonb_build_object('intentId',j.intent_id,'lease',j.lease_token,'quote',j.quote,'payload',j.payload,'firstSubmitAt',j.first_submit_at);
 end if;
 if p_action not in ('authorize','finish') or not(p_payload ?& array['intent','lease']) then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 select * into j from pothead_private.notification_test_outbox where intent_id=(p_payload->>'intent')::uuid for update;
 if not found or j.state<>'running' or j.lease_token is distinct from (p_payload->>'lease')::uuid or j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 if p_action='authorize' then
  if (select count(*) from jsonb_object_keys(p_payload))<>3 or not(p_payload?'payload') then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  m:=p_payload->'payload';
  perform 1 from pothead_private.orders o join pothead_private.notification_intents i on i.order_id=o.id where i.id=j.intent_id for update of o;
  q:=pothead_private.notification_test_quote(j.intent_id);
  if j.lease_until<=clock_timestamp()+interval '15 seconds' then raise exception 'PH_JOB_LEASE_LOST';end if;
  if q is distinct from j.quote then
   update pothead_private.notification_test_outbox set state=case when first_submit_at is null then 'queued' else 'review' end,lease_token=null,lease_until=null,quote=null,result_code='stale',due_at=clock_timestamp()+interval '30 seconds' where intent_id=j.intent_id;
   return null;
  end if;
  if m='null'::jsonb then
   update pothead_private.notification_test_outbox set state=case when first_submit_at is null then 'suppressed' else 'review' end,lease_token=null,lease_until=null,quote=null,result_code=case when first_submit_at is null then 'suppressed' else 'stale' end where intent_id=j.intent_id;
   return null;
  end if;
  if jsonb_typeof(m)<>'object' or (select count(*) from jsonb_object_keys(m))<>4 or not(m ?& array['from','to','subject','text']) or m->>'from' is distinct from 'The Pothead <onboarding@resend.dev>' or m->'to' is distinct from '["delivered@resend.dev"]'::jsonb or jsonb_typeof(m->'subject')<>'string' or jsonb_typeof(m->'text')<>'string' or m->>'subject' not like '[SANDBOX] %' or length(m->>'subject')>210 or m->>'subject' ~ '[[:cntrl:]]' or m->>'text' not like 'SANDBOX TEST — no real order or payment.%' or length(m->>'text')>10100 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  if j.payload is not null and (j.payload is distinct from m or clock_timestamp()>=j.first_submit_at+interval '20 hours') then
   update pothead_private.notification_test_outbox set state='review',lease_token=null,lease_until=null,quote=null,result_code='unsafe_retry' where intent_id=j.intent_id;return null;
  end if;
  -- Serialize the conservative rolling quota. Count distinct send authorizations, not successful mail.
  perform pg_advisory_xact_lock(40840,1);
  if j.first_submit_at is null and (select count(*) from pothead_private.notification_test_outbox where first_submit_at>clock_timestamp()-interval '24 hours')>=10 then
   update pothead_private.notification_test_outbox set state='queued',lease_token=null,lease_until=null,quote=null,attempts=attempts-1,due_at=clock_timestamp()+interval '1 hour' where intent_id=j.intent_id;return null;
  end if;
  if j.lease_until<=clock_timestamp()+interval '15 seconds' then raise exception 'PH_JOB_LEASE_LOST';end if;
  update pothead_private.notification_test_outbox set payload=coalesce(payload,m),first_submit_at=coalesce(first_submit_at,clock_timestamp()) where intent_id=j.intent_id returning * into j;
  return jsonb_build_object('payload',j.payload,'firstSubmitAt',j.first_submit_at);
 end if;
 if not(p_payload ?& array['state','code','providerId']) or (select count(*) from jsonb_object_keys(p_payload))<>5 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 d:=p_payload->>'state';code:=p_payload->>'code';pid:=(p_payload->>'providerId')::uuid;
 if d='accepted' and j.first_submit_at is not null and pid is not null and code='accepted' then
  update pothead_private.notification_test_outbox set state='accepted',provider_id=pid,lease_token=null,lease_until=null,quote=null,result_code=code where intent_id=j.intent_id;return jsonb_build_object('state','accepted');
 end if;
 if d is null or d not in ('retry','review') or pid is not null or code is null or code not in ('unsafe_retry','provider_retry','provider_rejected','uncertain_response','invalid_payload','render_failure') then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 d:=case when d='retry' and j.attempts<5 and (j.first_submit_at is null or clock_timestamp()+interval '5 minutes'<j.first_submit_at+interval '20 hours') then 'queued' else 'review' end;
 update pothead_private.notification_test_outbox set state=d,lease_token=null,lease_until=null,quote=null,result_code=code,due_at=clock_timestamp()+make_interval(secs=>30*(1<<attempts)) where intent_id=j.intent_id;
 return jsonb_build_object('state',d);
end $$;
create function public.pothead_notification_test_worker(p_action text,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$ select pothead_private.notification_test_worker(p_action,p_payload); $$;
revoke all on function pothead_private.notification_test_quote(uuid),pothead_private.notification_test_worker(text,jsonb),public.pothead_notification_test_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.notification_test_worker(text,jsonb),public.pothead_notification_test_worker(text,jsonb) to service_role;
commit;
