-- PH-051F: durable customer-test webhook inbox and bounded recovery.
begin;
alter table pothead_private.menu_v2_customer_control add column recovery_enabled boolean not null default false;
create table pothead_private.menu_v2_customer_payment_jobs(
 id text primary key check(length(id)<=160 and id ~ '^(evt|recover)_[A-Za-z0-9_-]+$'),
 reservation_id uuid not null,
 session_id text check(session_id ~ '^cs_test_[A-Za-z0-9]+$' and length(session_id)<=200),
 kind text not null check(kind in ('webhook','poll','unsent','unknown_create')),
 state text not null default 'queued' check(state in ('queued','running','done','review')),
 attempts integer not null default 0 check(attempts between 0 and 8),
 due_at timestamptz not null default clock_timestamp(),lease_token uuid,lease_until timestamptz,result_code text,
 created_at timestamptz not null default clock_timestamp(),
 check((state='running' and lease_token is not null and lease_until is not null) or (state<>'running' and lease_token is null and lease_until is null)),
 check((kind in ('webhook','poll'))=(session_id is not null))
);
create index menu_v2_customer_jobs_due on pothead_private.menu_v2_customer_payment_jobs(state,due_at,lease_until);
create index menu_v2_customer_jobs_reservation on pothead_private.menu_v2_customer_payment_jobs(reservation_id,state);
alter table pothead_private.menu_v2_customer_payment_jobs enable row level security;
revoke all on pothead_private.menu_v2_customer_payment_jobs from public,anon,authenticated,service_role;
create function pothead_private.menu_v2_customer_enqueue(p_event text,p_id uuid,p_sid text) returns text
language plpgsql volatile set search_path='' as $$
declare j pothead_private.menu_v2_customer_payment_jobs%rowtype;
begin
 if p_event is null or p_event !~ '^evt_[A-Za-z0-9_-]+$' or length(p_event)>160 or p_id is null or p_sid is null or p_sid !~ '^cs_test_[A-Za-z0-9]+$' or length(p_sid)>200 then raise exception 'PH_INVALID_PAYMENT_EVENT';end if;
 insert into pothead_private.menu_v2_customer_payment_jobs(id,reservation_id,session_id,kind) values(p_event,p_id,p_sid,'webhook') on conflict(id) do nothing;
 select * into strict j from pothead_private.menu_v2_customer_payment_jobs where id=p_event;
 if (j.reservation_id,j.session_id,j.kind) is distinct from (p_id,p_sid,'webhook'::text) then raise exception 'PH_EVENT_CONFLICT';end if;
 return j.state;
end $$;
create function pothead_private.menu_v2_customer_schedule(p_limit integer) returns integer
language plpgsql volatile set search_path='' as $$
declare h record;n integer:=0;inserted integer;k text;jid text;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'PH_INVALID_RECOVERY_LIMIT';end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-v2-customer-recovery',0));
 for h in select a.id,a.created_at,p.phase,p.session_id,p.expires_epoch from pothead_private.menu_v2_customer_allocations a left join pothead_private.menu_v2_customer_payment_quotes p on p.reservation_id=a.id
 where a.state='held' and (p.phase='attached' or (p.phase='creating' and p.expires_epoch<=extract(epoch from clock_timestamp())) or ((p.phase is null or p.phase='unstarted') and a.created_at<=clock_timestamp()-interval '15 minutes'))
 and not exists(select 1 from pothead_private.menu_v2_customer_payment_jobs j where j.reservation_id=a.id and j.state in ('queued','running','review'))
 order by a.created_at,a.id limit p_limit loop
  k:=case h.phase when 'attached' then 'poll' when 'creating' then 'unknown_create' else 'unsent' end;
  jid:='recover_'||replace(h.id::text,'-','')||'_'||floor(extract(epoch from clock_timestamp())/300)::bigint::text;
  insert into pothead_private.menu_v2_customer_payment_jobs(id,reservation_id,session_id,kind) values(jid,h.id,case when k='poll' then h.session_id else null end,k) on conflict(id) do nothing;
  get diagnostics inserted=row_count;n:=n+inserted;
 end loop;
 return n;
end $$;
create function pothead_private.menu_v2_customer_claim() returns jsonb
language plpgsql volatile set search_path='' as $$
declare j pothead_private.menu_v2_customer_payment_jobs%rowtype;
begin
 update pothead_private.menu_v2_customer_payment_jobs set state='review',result_code='retry_exhausted',lease_token=null,lease_until=null where state='running' and lease_until<=clock_timestamp() and attempts>=8;
 select * into j from pothead_private.menu_v2_customer_payment_jobs where attempts<8 and ((state='queued' and due_at<=clock_timestamp()) or (state='running' and lease_until<=clock_timestamp())) order by due_at,id limit 1 for update skip locked;
 if not found then return null;end if;
 update pothead_private.menu_v2_customer_payment_jobs set state='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '90 seconds' where id=j.id returning * into j;
 return jsonb_build_object('id',j.id,'reservationId',j.reservation_id,'sessionId',j.session_id,'kind',j.kind,'lease',j.lease_token,'attempt',j.attempts);
end $$;
create function pothead_private.menu_v2_customer_fail(p_job text,p_lease uuid) returns text
language plpgsql volatile set search_path='' as $$
declare j pothead_private.menu_v2_customer_payment_jobs%rowtype;target text;
begin
 select * into j from pothead_private.menu_v2_customer_payment_jobs where id=p_job for update;
 if not found or j.state<>'running' or j.lease_token is distinct from p_lease or j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 target:=case when j.attempts>=8 then 'review' else 'queued' end;
 update pothead_private.menu_v2_customer_payment_jobs set state=target,result_code=case when target='review' then 'retry_exhausted' else 'retryable_failure' end,lease_token=null,lease_until=null,due_at=clock_timestamp()+make_interval(secs=>least(900,15*(1<<j.attempts))) where id=j.id;
 return target;
end $$;
-- Reconcile and acknowledge in one transaction under the current lease.
create function pothead_private.menu_v2_customer_finish(p_job text,p_lease uuid,p_facts jsonb) returns jsonb
language plpgsql volatile set search_path='' as $$
declare j pothead_private.menu_v2_customer_payment_jobs%rowtype;a pothead_private.menu_v2_customer_allocations%rowtype;p pothead_private.menu_v2_customer_payment_quotes%rowtype;r jsonb;code text;target text;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 select * into j from pothead_private.menu_v2_customer_payment_jobs where id=p_job for update;
 if not found or j.state<>'running' or j.lease_token is distinct from p_lease or j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=j.reservation_id) then code:='unknown_reservation';
 else
  a:=pothead_private.menu_v2_customer_payment_lock(j.reservation_id);
  select * into p from pothead_private.menu_v2_customer_payment_quotes where reservation_id=a.id;
  if j.kind in ('webhook','poll') then
   if jsonb_typeof(p_facts) is distinct from 'object' or octet_length(p_facts::text)>8192 or p_facts->>'id' is distinct from j.session_id then raise exception 'PH_INVALID_PAYMENT_OBSERVATION';end if;
   if p.reservation_id is null or p.phase='unstarted' then code:='unexpected_provider_session';
   else r:=pothead_private.menu_v2_customer_reconcile_payment(a.id,p_facts);code:=r->>'decision';end if;
  elsif p_facts is not null then raise exception 'PH_INVALID_PAYMENT_OBSERVATION';
  elsif j.kind='unsent' then
   if a.state<>'held' then code:='already_terminal';
   elsif a.created_at>clock_timestamp()-interval '15 minutes' or (p.reservation_id is not null and p.phase<>'unstarted') then code:='unsent_changed';
   else update pothead_private.menu_v2_customer_allocations set state='released' where id=a.id;code:='unsent_released';end if;
  else
   if a.state<>'held' then code:='already_terminal';
   elsif p.phase='attached' then code:='unsent_changed';
   else code:='uncertain_session_creation';end if;
  end if;
 end if;
 target:=case when code in ('confirm_once','release_once','already_confirmed','already_released','wait','unsent_released','unsent_changed','already_terminal') then 'done' else 'review' end;
 if j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 update pothead_private.menu_v2_customer_payment_jobs set state=target,result_code=code,lease_token=null,lease_until=null where id=j.id;
 return jsonb_build_object('state',target,'code',code);
end $$;
create function pothead_private.menu_v2_customer_recovery_worker(p_action text,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.menu_v2_customer_control where recovery_enabled) then raise exception 'PH_V2_CUSTOMER_RECOVERY_DISABLED';end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>12000 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 case p_action
 when 'enqueue' then
  if not(p_payload ?& array['event','reservation','session']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return to_jsonb(pothead_private.menu_v2_customer_enqueue(p_payload->>'event',(p_payload->>'reservation')::uuid,p_payload->>'session'));
 when 'schedule' then
  if not(p_payload?'limit') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return to_jsonb(pothead_private.menu_v2_customer_schedule((p_payload->>'limit')::integer));
 when 'claim' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return pothead_private.menu_v2_customer_claim();
 when 'finish' then
  if not(p_payload ?& array['job','lease','facts']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return pothead_private.menu_v2_customer_finish(p_payload->>'job',(p_payload->>'lease')::uuid,nullif(p_payload->'facts','null'::jsonb));
 when 'fail' then
  if not(p_payload ?& array['job','lease']) or (select count(*) from jsonb_object_keys(p_payload))<>2 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return to_jsonb(pothead_private.menu_v2_customer_fail(p_payload->>'job',(p_payload->>'lease')::uuid));
 else raise exception 'PH_INVALID_WORKER_REQUEST';
 end case;
end $$;
create function public.pothead_menu_v2_customer_recovery_worker(p_action text,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_recovery_worker(p_action,p_payload);$$;
revoke all on function pothead_private.menu_v2_customer_enqueue(text,uuid,text),pothead_private.menu_v2_customer_schedule(integer),pothead_private.menu_v2_customer_claim(),pothead_private.menu_v2_customer_fail(text,uuid),pothead_private.menu_v2_customer_finish(text,uuid,jsonb),pothead_private.menu_v2_customer_recovery_worker(text,jsonb),public.pothead_menu_v2_customer_recovery_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_recovery_worker(text,jsonb),public.pothead_menu_v2_customer_recovery_worker(text,jsonb) to service_role;
commit;
