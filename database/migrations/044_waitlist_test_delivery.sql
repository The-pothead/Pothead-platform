-- PH-041E3: fixed simulator recipient only; live waitlist send remains hard-disabled.
begin;
alter table pothead_private.commerce_control add column waitlist_test_send_enabled boolean not null default false;
create table pothead_private.waitlist_test_outbox(
 entry_id uuid primary key references pothead_private.drop_waitlist(id) on delete restrict,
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
alter table pothead_private.waitlist_test_outbox enable row level security;
revoke all on pothead_private.waitlist_test_outbox from public,anon,authenticated,service_role;
create index waitlist_test_outbox_due on pothead_private.waitlist_test_outbox(state,due_at);

create function pothead_private.waitlist_test_payload() returns jsonb
language sql immutable security invoker set search_path='' as $$
 select jsonb_build_object('from','The Pothead <onboarding@resend.dev>','to',jsonb_build_array('delivered@resend.dev'),'subject','[SANDBOX] Potatoes may be available again','text',E'SANDBOX TEST — no real order or payment.\n\nThe Pothead: Availability may have returned for your selected drop. Check current availability before ordering. No reservation or priority is guaranteed.');
$$;
create function pothead_private.waitlist_test_quote(p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('testRecipient','delivered@resend.dev','entryId',e.id)
 from pothead_private.drop_waitlist e join pothead_private.waitlist_rehearsals r on r.entry_id=e.id
 join pothead_private.guest_passes g on g.order_key=e.guest_key
 where e.id=p_id and e.email='delivered@resend.dev' and e.consent_version=1 and e.withdrawn_at is null
 and e.expires_at>clock_timestamp() and g.expires_at>clock_timestamp() and g.order_id is null
 and not exists(select 1 from pothead_private.payment_holds h where h.id=e.guest_key)
 and pothead_private.waitlist_can_order(e.drop_id,clock_timestamp());
$$;
create function pothead_private.waitlist_test_worker(p_action text,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare j pothead_private.waitlist_test_outbox%rowtype;q jsonb;m jsonb;d text;code text;n integer;pid uuid;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and waitlist_enabled and waitlist_rehearsal_enabled and waitlist_test_send_enabled and not waitlist_send_enabled and checkout_enabled and worker_enabled and notification_test_send_enabled and notification_webhook_enabled) then raise exception 'PH_WAITLIST_TEST_SEND_DISABLED';end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or pg_column_size(p_payload)>50000 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 if p_action='schedule' and p_payload='{}'::jsonb then
  insert into pothead_private.waitlist_test_outbox(entry_id)
  select i.id from pothead_private.drop_waitlist i where pothead_private.waitlist_test_quote(i.id) is not null and not exists(select 1 from pothead_private.waitlist_test_outbox x where x.entry_id=i.id)
  order by i.joined_at,i.id limit 20 on conflict do nothing;
  get diagnostics n=row_count;return to_jsonb(n);
 end if;
 if p_action='claim' and p_payload='{}'::jsonb then
  select * into j from pothead_private.waitlist_test_outbox where (state='queued' and due_at<=clock_timestamp()) or (state='running' and lease_until<=clock_timestamp()) order by due_at,entry_id limit 1 for update skip locked;
  if not found then return null;end if;
  q:=pothead_private.waitlist_test_quote(j.entry_id);
  if j.attempts>=5 or (j.first_submit_at is not null and clock_timestamp()>=j.first_submit_at+interval '20 hours') or q is null then
   update pothead_private.waitlist_test_outbox set state=case when q is null and first_submit_at is null then 'suppressed' else 'review' end,lease_token=null,lease_until=null,quote=null,result_code=case when q is null and first_submit_at is null then 'suppressed' else 'retry_exhausted' end where entry_id=j.entry_id;
   return null;
  end if;
  update pothead_private.waitlist_test_outbox set state='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '90 seconds',due_at=clock_timestamp()+interval '90 seconds',quote=q where entry_id=j.entry_id returning * into j;
  return jsonb_build_object('intentId',j.entry_id,'lease',j.lease_token,'quote',j.quote,'payload',j.payload,'firstSubmitAt',j.first_submit_at);
 end if;
 if p_action not in ('authorize','finish') or not(p_payload ?& array['intent','lease']) then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 select * into j from pothead_private.waitlist_test_outbox where entry_id=(p_payload->>'intent')::uuid for update;
 if not found or j.state<>'running' or j.lease_token is distinct from (p_payload->>'lease')::uuid or j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 if p_action='authorize' then
  if (select count(*) from jsonb_object_keys(p_payload))<>3 or not(p_payload?'payload') then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  m:=p_payload->'payload';
  perform 1 from pothead_private.drop_waitlist e where e.id=j.entry_id for update of e;
  q:=pothead_private.waitlist_test_quote(j.entry_id);
  if q is null then
   update pothead_private.waitlist_test_outbox set state=case when first_submit_at is null then 'suppressed' else 'review' end,lease_token=null,lease_until=null,quote=null,result_code=case when first_submit_at is null then 'suppressed' else 'stale' end where entry_id=j.entry_id;
   return null;
  end if;
  if j.lease_until<=clock_timestamp()+interval '15 seconds' then raise exception 'PH_JOB_LEASE_LOST';end if;
  if q is distinct from j.quote then
   update pothead_private.waitlist_test_outbox set state=case when first_submit_at is null then 'queued' else 'review' end,lease_token=null,lease_until=null,quote=null,result_code='stale',due_at=clock_timestamp()+interval '30 seconds' where entry_id=j.entry_id;
   return null;
  end if;
  if m='null'::jsonb then
   update pothead_private.waitlist_test_outbox set state=case when first_submit_at is null then 'suppressed' else 'review' end,lease_token=null,lease_until=null,quote=null,result_code=case when first_submit_at is null then 'suppressed' else 'stale' end where entry_id=j.entry_id;
   return null;
  end if;
  if m is distinct from pothead_private.waitlist_test_payload() then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  if j.payload is not null and (j.payload is distinct from m or clock_timestamp()>=j.first_submit_at+interval '20 hours') then
   update pothead_private.waitlist_test_outbox set state='review',lease_token=null,lease_until=null,quote=null,result_code='unsafe_retry' where entry_id=j.entry_id;return null;
  end if;
  -- Serialize the conservative rolling quota. Count distinct send authorizations, not successful mail.
  perform pg_advisory_xact_lock(40840,1);
  if j.first_submit_at is null and ((select count(*) from pothead_private.notification_test_outbox where first_submit_at>clock_timestamp()-interval '24 hours')+(select count(*) from pothead_private.waitlist_test_outbox where first_submit_at>clock_timestamp()-interval '24 hours'))>=10 then
   update pothead_private.waitlist_test_outbox set state='queued',lease_token=null,lease_until=null,quote=null,attempts=attempts-1,due_at=clock_timestamp()+interval '1 hour' where entry_id=j.entry_id;return null;
  end if;
  if j.lease_until<=clock_timestamp()+interval '15 seconds' then raise exception 'PH_JOB_LEASE_LOST';end if;
  update pothead_private.waitlist_test_outbox set payload=coalesce(payload,m),first_submit_at=coalesce(first_submit_at,clock_timestamp()) where entry_id=j.entry_id returning * into j;
  return jsonb_build_object('payload',j.payload,'firstSubmitAt',j.first_submit_at);
 end if;
 if not(p_payload ?& array['state','code','providerId']) or (select count(*) from jsonb_object_keys(p_payload))<>5 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 d:=p_payload->>'state';code:=p_payload->>'code';pid:=(p_payload->>'providerId')::uuid;
 if d='accepted' and j.first_submit_at is not null and pid is not null and code='accepted' then
  update pothead_private.waitlist_test_outbox set state='accepted',provider_id=pid,lease_token=null,lease_until=null,quote=null,result_code=code where entry_id=j.entry_id;return jsonb_build_object('state','accepted');
 end if;
 if d is null or d not in ('retry','review') or pid is not null or code is null or code not in ('unsafe_retry','provider_retry','provider_rejected','uncertain_response','invalid_payload','render_failure') then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 d:=case when d='retry' and j.attempts<5 and (j.first_submit_at is null or clock_timestamp()+interval '5 minutes'<j.first_submit_at+interval '20 hours') then 'queued' else 'review' end;
 update pothead_private.waitlist_test_outbox set state=d,lease_token=null,lease_until=null,quote=null,result_code=code,due_at=clock_timestamp()+make_interval(secs=>30*(1<<attempts)) where entry_id=j.entry_id;
 return jsonb_build_object('state',d);
end $$;

create function public.pothead_waitlist_test_worker(p_action text,p_payload jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.waitlist_test_worker(p_action,p_payload); $$;
revoke all on function pothead_private.waitlist_test_payload(),pothead_private.waitlist_test_quote(uuid),pothead_private.waitlist_test_worker(text,jsonb),public.pothead_waitlist_test_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.waitlist_test_worker(text,jsonb),public.pothead_waitlist_test_worker(text,jsonb) to service_role;
-- Both queues share the original advisory lock and ten-per-24-hour authorization limit.
create or replace function pothead_private.notification_test_worker(p_action text,p_payload jsonb) returns jsonb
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
  if jsonb_typeof(m)<>'object' or (select count(*) from jsonb_object_keys(m))<>4 or not(m ?& array['from','to','subject','text']) or m->>'from' is distinct from 'The Pothead <onboarding@resend.dev>' or m->'to' is distinct from jsonb_build_array(q->>'testRecipient') or jsonb_typeof(m->'subject')<>'string' or jsonb_typeof(m->'text')<>'string' or m->>'subject' not like '[SANDBOX] %' or length(m->>'subject')>210 or m->>'subject' ~ '[[:cntrl:]]' or m->>'text' not like 'SANDBOX TEST — no real order or payment.%' or length(m->>'text')>10100 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  if j.payload is not null and (j.payload is distinct from m or clock_timestamp()>=j.first_submit_at+interval '20 hours') then
   update pothead_private.notification_test_outbox set state='review',lease_token=null,lease_until=null,quote=null,result_code='unsafe_retry' where intent_id=j.intent_id;return null;
  end if;
  -- Serialize the conservative rolling quota. Count distinct send authorizations, not successful mail.
  perform pg_advisory_xact_lock(40840,1);
  if j.first_submit_at is null and ((select count(*) from pothead_private.notification_test_outbox where first_submit_at>clock_timestamp()-interval '24 hours')+(select count(*) from pothead_private.waitlist_test_outbox where first_submit_at>clock_timestamp()-interval '24 hours'))>=10 then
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

create or replace function pothead_private.edge_authorize(p_action text,p_digest text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare c pothead_private.commerce_control%rowtype;
begin
 select * into c from pothead_private.commerce_control where singleton;
 if not found or not c.worker_enabled or not exists(select 1 from pothead_private.preview_gate where enabled) then return false;end if;
 if p_action='webhook' then return p_digest is null and c.edge_webhook_enabled;end if;
 if p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or c.edge_scheduler_digest is distinct from p_digest then return false;end if;
 if p_action='probe' then return true;end if;
 if not c.edge_scheduler_enabled then return false;end if;
 if p_action='tick' then return true;end if;
 if p_action='refund' then return c.refund_worker_enabled;end if;
 if p_action='audit' then return c.external_audit_enabled;end if;
 if p_action='notification_rehearsal' then return c.notification_capture_enabled and c.notification_rehearsal_enabled;end if;
 if p_action='notification_reminders' then return c.notification_capture_enabled and c.notification_rehearsal_enabled and c.notification_reminder_rehearsal_enabled;end if;
 if p_action='notification_test_send' then return c.notification_capture_enabled and c.notification_test_send_enabled;end if;
 if p_action='sms_rehearsal' then return c.notification_capture_enabled and c.sms_rehearsal_enabled and not c.sms_test_send_enabled;end if;
 if p_action='waitlist_rehearsal' then return c.waitlist_enabled and c.waitlist_rehearsal_enabled and not c.waitlist_send_enabled;end if;
 if p_action='waitlist_test_send' then return c.waitlist_enabled and c.waitlist_rehearsal_enabled and c.waitlist_test_send_enabled and not c.waitlist_send_enabled and c.notification_test_send_enabled and c.notification_webhook_enabled and c.checkout_enabled;end if;
 if p_action='work' then
 return exists(select 1 from pothead_private.payment_jobs j where j.state='queued' and j.due_at<=clock_timestamp() or j.state='running' and j.lease_until<=clock_timestamp())
 or exists(select 1 from pothead_private.payment_holds h where h.state='held' and (h.phase='attached' or h.expires_epoch<=extract(epoch from clock_timestamp())) and not exists(select 1 from pothead_private.payment_jobs j where j.hold_id=h.id and j.state in ('queued','running','review')))
 or (c.refund_worker_enabled and (exists(select 1 from pothead_private.refund_jobs j where j.state='queued' and j.due_at<=clock_timestamp() or j.state='running' and j.lease_until<=clock_timestamp()) or exists(select 1 from pothead_private.refund_requests r where r.state in ('requested','submitting','pending','requires_action') and not exists(select 1 from pothead_private.refund_jobs j where j.request_id=r.id))));
 end if;
 return false;
end $$;




create or replace function pothead_private.preview_waitlist(p_drop uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d pothead_private.drops%rowtype;r jsonb;
begin
 perform pothead_private.preview_require_owner();
 select * into d from pothead_private.drops where id=p_drop;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 with scope as (
 select e.id,e.withdrawn_at,e.expires_at,x.entry_id as rehearsal,b.state,
 case when b.state='accepted' then
  case when coalesce(p.failed,false) and coalesce(p.delivered,false) then 'review'
       when coalesce(p.failed,false) then 'failed'
       when coalesce(p.delivered,false) then 'delivered'
       when coalesce(p.delayed,false) then 'delayed'
       when coalesce(p.sent,false) then 'sent' else 'accepted' end
  else b.state end as delivery
 from pothead_private.drop_waitlist e left join pothead_private.waitlist_rehearsals x on x.entry_id=e.id
 left join pothead_private.waitlist_test_outbox b on b.entry_id=e.id
 left join lateral(select bool_or(kind in ('email.bounced','email.failed','email.suppressed','email.complained')) as failed,bool_or(kind='email.delivered') as delivered,bool_or(kind='email.sent') as sent,bool_or(kind='email.delivery_delayed') as delayed from pothead_private.notification_provider_events where provider_id=b.provider_id)p on true
 where e.drop_id=p_drop)
 select jsonb_build_object('total',count(*),'waiting',count(*) filter(where withdrawn_at is null and expires_at>clock_timestamp() and d.status='published' and d.sales_close_at>clock_timestamp()+interval '35 minutes'),'withdrawn',count(*) filter(where withdrawn_at is not null),'expired',count(*) filter(where withdrawn_at is null and (expires_at<=clock_timestamp() or d.status<>'published' or d.sales_close_at<=clock_timestamp()+interval '35 minutes')),'rehearsed',count(rehearsal),'simulator_accepted',count(*) filter(where state='accepted'),'simulator_delivered',count(*) filter(where delivery='delivered'),'simulator_review',count(*) filter(where delivery in ('review','failed')),'simulator_pending',count(*) filter(where delivery in ('queued','running','accepted','sent','delayed'))) into r from scope;
 return r;
end $$;

commit;
