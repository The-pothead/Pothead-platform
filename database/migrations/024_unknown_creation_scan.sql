-- PH-033F2: bounded discovery of a lost Checkout create response.
-- Absence is not proof of nonpayment: this migration never releases a hold.
begin;
create table pothead_private.unknown_creation_scans(
 job_id text primary key references pothead_private.payment_jobs(id) on delete restrict,
 hold_id uuid not null references pothead_private.payment_holds(id) on delete restrict,
 window_start bigint not null,
 window_end bigint not null check(window_end>=window_start),
 pages integer not null check(pages between 1 and 3),
 scanned integer not null check(scanned between 0 and 300),
 matches integer not null check(matches between 0 and scanned),
 complete boolean not null,
 session_id text check(session_id ~ '^cs_test_[A-Za-z0-9]+$' and length(session_id)<=200),
 outcome text not null check(outcome in ('candidate_queued','no_match_review','multiple_matches_review','incomplete_review')),
 checked_at timestamptz not null default clock_timestamp(),
 check((outcome='candidate_queued')=(session_id is not null))
);
alter table pothead_private.unknown_creation_scans enable row level security;
revoke all on pothead_private.unknown_creation_scans from public,anon,authenticated,service_role;
create function pothead_private.unknown_creation_worker(p_action text,p_job text,p_scan jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare j pothead_private.payment_jobs%rowtype;h pothead_private.payment_holds%rowtype;v jsonb;outcome text;sid text;n int;m int;pages int;complete boolean;ws bigint;we bigint;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and worker_enabled and edge_scheduler_enabled) then raise exception 'PH_COMMERCE_WORKER_DISABLED';end if;
 if p_action='next' and p_job is null and p_scan is null then
  select jsonb_build_object('jobId',pj.id,'holdId',ph.id,'windowStart',greatest(0,ph.created_epoch-60),'windowEnd',ph.expires_epoch+60) into v
  from pothead_private.payment_jobs pj join pothead_private.payment_holds ph on ph.id=pj.hold_id
  where pj.kind='unknown_create' and pj.state='review' and pj.result_code='uncertain_session_creation'
    and ph.state='held' and ph.phase='creating' and ph.session_id is null and ph.expires_epoch+300<=extract(epoch from clock_timestamp())
    and not exists(select 1 from pothead_private.unknown_creation_scans s where s.job_id=pj.id)
    and not exists(select 1 from pothead_private.payment_jobs other where other.hold_id=ph.id and other.state in ('queued','running'))
  order by ph.expires_epoch,pj.id limit 1;
  return v;
 end if;
 if p_action is distinct from 'record' or p_job is null or length(p_job)>160 or p_scan is null or jsonb_typeof(p_scan)<>'object' or pg_column_size(p_scan)>2048 or not(p_scan ?& array['windowStart','windowEnd','pages','scanned','matches','complete','sessionId']) or (select count(*) from jsonb_object_keys(p_scan))<>7 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 select * into j from pothead_private.payment_jobs where id=p_job for update;
 if not found or j.kind<>'unknown_create' then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 select to_jsonb(s) into v from pothead_private.unknown_creation_scans s where s.job_id=j.id;
 if found then return jsonb_build_object('outcome',v->>'outcome');end if;
 if j.state<>'review' or j.result_code<>'uncertain_session_creation' then return jsonb_build_object('outcome','stale');end if;
 select * into h from pothead_private.payment_holds where id=j.hold_id for update;
 if not found or h.state<>'held' or h.phase<>'creating' or h.session_id is not null or h.expires_epoch+300>extract(epoch from clock_timestamp()) then return jsonb_build_object('outcome','stale');end if;
 if exists(select 1 from pothead_private.payment_jobs other where other.hold_id=h.id and other.state in ('queued','running')) then return jsonb_build_object('outcome','stale');end if;
 if jsonb_typeof(p_scan->'complete')<>'boolean' or jsonb_typeof(p_scan->'pages')<>'number' or jsonb_typeof(p_scan->'scanned')<>'number' or jsonb_typeof(p_scan->'matches')<>'number' or jsonb_typeof(p_scan->'windowStart')<>'number' or jsonb_typeof(p_scan->'windowEnd')<>'number' then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 ws:=(p_scan->>'windowStart')::bigint;we:=(p_scan->>'windowEnd')::bigint;pages:=(p_scan->>'pages')::int;n:=(p_scan->>'scanned')::int;m:=(p_scan->>'matches')::int;complete:=(p_scan->>'complete')::boolean;sid:=p_scan->>'sessionId';
 if ws is distinct from greatest(0,h.created_epoch-60) or we is distinct from h.expires_epoch+60 or pages not between 1 and 3 or n not between 0 and pages*100 or m not between 0 and n or (sid is not null and (sid !~ '^cs_test_[A-Za-z0-9]+$' or length(sid)>200)) or ((complete and m=1) is distinct from (sid is not null)) then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 outcome:=case when not complete then 'incomplete_review' when m=0 then 'no_match_review' when m>1 then 'multiple_matches_review' else 'candidate_queued' end;
 insert into pothead_private.unknown_creation_scans(job_id,hold_id,window_start,window_end,pages,scanned,matches,complete,session_id,outcome) values(j.id,h.id,ws,we,pages,n,m,complete,sid,outcome);
 if outcome='candidate_queued' then
  -- A separate real GET by the existing fenced poll worker must validate all
  -- quote fields before attaching, converting, or releasing the reservation.
  insert into pothead_private.payment_jobs(id,hold_id,session_id,kind) values('reconcile_discovery_'||replace(h.id::text,'-',''),h.id,sid,'poll');
  update pothead_private.payment_jobs set state='done',result_code='recovery_session_identified' where id=j.id;
 end if;
 return jsonb_build_object('outcome',outcome);
end $$;
create function public.pothead_unknown_creation_worker(p_action text,p_job text,p_scan jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.unknown_creation_worker(p_action,p_job,p_scan); $$;
revoke all on function pothead_private.unknown_creation_worker(text,text,jsonb),public.pothead_unknown_creation_worker(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.unknown_creation_worker(text,text,jsonb),public.pothead_unknown_creation_worker(text,text,jsonb) to service_role;
commit;
