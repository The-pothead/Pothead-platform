-- PH-031C: dormant durable webhook inbox and recovery jobs.
begin;
create table pothead_private.payment_jobs(
 id text primary key check(length(id)<=160 and id ~ '^(evt|reconcile)_[A-Za-z0-9_-]+$'),
 hold_id uuid not null,
 session_id text check(length(session_id)<=200 and session_id ~ '^cs_test_[A-Za-z0-9]+$'),
 kind text not null check(kind in ('webhook','poll','unsent','unknown_create')),
 state text not null default 'queued' check(state in ('queued','running','done','review')),
 attempts integer not null default 0 check(attempts between 0 and 8),
 due_at timestamptz not null default clock_timestamp(),
 lease_token uuid,lease_until timestamptz,
 result_code text,
 created_at timestamptz not null default clock_timestamp(),
 check((state='running' and lease_token is not null and lease_until is not null) or (state<>'running' and lease_token is null and lease_until is null)),
 check((kind in ('webhook','poll') and session_id is not null) or (kind in ('unsent','unknown_create') and session_id is null))
);
create index payment_jobs_due_idx on pothead_private.payment_jobs(state,due_at,lease_until);
create index payment_jobs_hold_idx on pothead_private.payment_jobs(hold_id,created_at);
alter table pothead_private.payment_jobs enable row level security;
revoke all on pothead_private.payment_jobs from public,anon,authenticated,service_role;

-- Only a trusted server after signature verification may enqueue webhook IDs.
-- Retain unknown hold IDs for investigation rather than losing the delivery.
create function pothead_private.enqueue_payment_event(p_event text,p_hold uuid,p_session text) returns text
language plpgsql volatile security invoker set search_path='' as $$
declare j pothead_private.payment_jobs%rowtype;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 if p_event is null or p_event !~ '^evt_[A-Za-z0-9_-]+$' or length(p_event)>160 or p_hold is null or p_session is null or p_session !~ '^cs_test_[A-Za-z0-9]+$' or length(p_session)>200 then raise exception 'PH_INVALID_PAYMENT_EVENT';end if;
 insert into pothead_private.payment_jobs(id,hold_id,session_id,kind) values(p_event,p_hold,p_session,'webhook') on conflict(id) do nothing;
 select * into j from pothead_private.payment_jobs where id=p_event;
 if (j.hold_id,j.session_id,j.kind) is distinct from (p_hold,p_session,'webhook'::text) then raise exception 'PH_EVENT_CONFLICT';end if;
 return j.state;
end $$;

-- Bounded scan. One job per hold per five-minute bucket; an outstanding job
-- suppresses another poll. Never release a creating hold on a clock alone.
create function pothead_private.schedule_payment_recovery(p_limit integer) returns integer
language plpgsql volatile security invoker set search_path='' as $$
declare h record; n integer:=0; k text; sid text; jid text; inserted integer;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'PH_INVALID_RECOVERY_LIMIT';end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-payment-recovery-scan',0));
 for h in select * from pothead_private.payment_holds ph where ph.state='held'
 and (ph.phase='attached' or ph.expires_epoch<=floor(extract(epoch from clock_timestamp()))::bigint)
 and not exists(select 1 from pothead_private.payment_jobs j where j.hold_id=ph.id and j.state in ('queued','running','review'))
 order by ph.expires_epoch,ph.id limit p_limit loop
  k:=case h.phase when 'attached' then 'poll' when 'unstarted' then 'unsent' else 'unknown_create' end;
  sid:=case when k='poll' then h.session_id else null end;
  jid:='reconcile_'||replace(h.id::text,'-','')||'_'||floor(extract(epoch from clock_timestamp())/300)::bigint::text;
  insert into pothead_private.payment_jobs(id,hold_id,session_id,kind) values(jid,h.id,sid,k) on conflict(id) do nothing;
  get diagnostics inserted=row_count;n:=n+inserted;
 end loop;
 return n;
end $$;
create function pothead_private.claim_payment_job() returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare j pothead_private.payment_jobs%rowtype;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 -- Exhausted abandoned jobs are visible as review, never silently discarded.
 update pothead_private.payment_jobs set state='review',result_code='retry_exhausted',lease_token=null,lease_until=null
 where state='running' and lease_until<=clock_timestamp() and attempts>=8;
 select * into j from pothead_private.payment_jobs where attempts<8 and ((state='queued' and due_at<=clock_timestamp()) or (state='running' and lease_until<=clock_timestamp())) order by due_at,id limit 1 for update skip locked;
 if not found then return null;end if;
 update pothead_private.payment_jobs set state='running',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '90 seconds' where id=j.id returning * into j;
 return jsonb_build_object('id',j.id,'holdId',j.hold_id,'sessionId',j.session_id,'kind',j.kind,'lease',j.lease_token,'attempt',j.attempts);
end $$;
create function pothead_private.fail_payment_job(p_job text,p_lease uuid) returns text
language plpgsql volatile security invoker set search_path='' as $$
declare j pothead_private.payment_jobs%rowtype; target text;
begin
 select * into j from pothead_private.payment_jobs where id=p_job for update;
 if not found or j.state<>'running' or j.lease_token is distinct from p_lease or j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 target:=case when j.attempts>=8 then 'review' else 'queued' end;
 update pothead_private.payment_jobs set state=target,result_code=case when target='review' then 'retry_exhausted' else 'retryable_failure' end,lease_token=null,lease_until=null,due_at=clock_timestamp()+make_interval(secs=>least(900,15*(1<<j.attempts))) where id=j.id;
 return target;
end $$;

-- Atomic apply + acknowledgement. Old workers cannot commit after lease loss.
-- Only the private trusted worker may submit authoritative Stripe facts.
create function pothead_private.finish_payment_job(p_job text,p_lease uuid,p_facts jsonb) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare j pothead_private.payment_jobs%rowtype; h pothead_private.payment_holds%rowtype; r jsonb; code text; target text; expected jsonb;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 select * into j from pothead_private.payment_jobs where id=p_job for update;
 if not found or j.state<>'running' or j.lease_token is distinct from p_lease or j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 select * into h from pothead_private.payment_holds where id=j.hold_id;
 if not found then code:='unknown_hold';
 elsif j.kind='unknown_create' then code:='uncertain_session_creation';
 elsif j.kind='unsent' then
  -- Recheck after locks in release function; never release if create began.
  if h.phase='unstarted' then
   begin perform pothead_private.payment_release_unsent(h.id);code:='unsent_released';
   exception when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise;end if;code:='unsent_changed';end;
  else code:='unsent_changed';end if;
 else
  if p_facts is null or jsonb_typeof(p_facts)<>'object' or pg_column_size(p_facts)>8192 then raise exception 'PH_INVALID_PAYMENT_OBSERVATION';end if;
  -- Recover a session whose creation response was lost, only when the
  -- authoritative session exactly matches the stored quote and metadata.
  expected:=jsonb_build_object('id',j.session_id,'livemode',false,'mode','payment','currency','usd','amount_subtotal',h.subtotal_cents,'amount_total',h.subtotal_cents,'client_reference_id',h.id::text,'metadata',jsonb_build_object('reservation_id',h.id::text,'environment','pothead-test'),'expires_at',h.expires_epoch,'total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
  if h.state='held' and h.phase='creating' and p_facts @> expected then
   -- Follow common lock order before taking hold row lock in attach.
   perform 1 from pothead_private.drops where id=h.drop_id for update;
   perform pg_advisory_xact_lock(hashtextextended('pothead-stock-ledger',0));
   begin perform pothead_private.payment_attach_session(h.id,j.session_id);
   exception when unique_violation then code:='session_already_bound';
   when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise;end if;code:='session_binding_conflict';end;
  end if;
  if code is null then
   r:=pothead_private.apply_test_payment_observation(h.id,j.id,j.session_id,p_facts);
   code:=r->>'decision';
  end if;
 end if;
 target:=case when code in ('confirm_once','release_once','already_confirmed','already_released','wait','unsent_released') then 'done' else 'review' end;
 -- If a lock wait outlived the lease, roll back the whole application.
 if j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 update pothead_private.payment_jobs set state=target,result_code=code,lease_token=null,lease_until=null where id=j.id;
 return jsonb_build_object('state',target,'code',code,'observation',r);
end $$;
revoke all on function pothead_private.enqueue_payment_event(text,uuid,text),pothead_private.schedule_payment_recovery(integer),pothead_private.claim_payment_job(),pothead_private.fail_payment_job(text,uuid),pothead_private.finish_payment_job(text,uuid,jsonb) from public,anon,authenticated,service_role;
commit;
