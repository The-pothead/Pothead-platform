-- PH-053G: dedicated, revocable read-only capability; no owner or service credential.
begin;
create table pothead_private.menu_v2_monitor_credential(
 singleton boolean primary key default true check(singleton),
 token_digest bytea not null check(octet_length(token_digest)=32),
 expires_at timestamptz not null
);
alter table pothead_private.menu_v2_monitor_credential enable row level security;
revoke all on pothead_private.menu_v2_monitor_credential from public,anon,authenticated,service_role;
-- Intentionally empty until separately authorized provisioning.
create function pothead_private.menu_v2_monitor_snapshot(p_token text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare t timestamptz:=statement_timestamp(); q jsonb; h jsonb; active boolean; last_success timestamptz; last_status text; scheduler text:='unknown';
begin
 if p_token is null or octet_length(p_token)<>64 or p_token !~ '^[a-f0-9]{64}$' then raise exception 'PH_MONITOR_DENIED';end if;
 if not exists(select 1 from pothead_private.menu_v2_monitor_credential where singleton and expires_at>t and token_digest=pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8'))) then raise exception 'PH_MONITOR_DENIED';end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_MONITOR_UNAVAILABLE';end if;
 select jsonb_build_object('queued',count(*) filter(where state='queued'),
 'due',count(*) filter(where state='queued' and due_at<=t),
 'running',count(*) filter(where state='running'),
 'expiredLeases',count(*) filter(where state='running' and lease_until<=t),
 'review',count(*) filter(where state='review'),
 'retrying',count(*) filter(where state in ('queued','running') and attempts>=2),
 'oldestDueSeconds',coalesce(floor(extract(epoch from t-min(due_at) filter(where state='queued' and due_at<=t)))::bigint,0))
 into q from pothead_private.menu_v2_customer_payment_jobs;
 -- Hosted pg_cron is optional in disposable CI. Do not read job commands or return identifiers.
 if to_regclass('cron.job') is not null and to_regclass('cron.job_run_details') is not null then
  begin
   execute 'select j.active,(select max(d.end_time) from cron.job_run_details d where d.jobid=j.jobid and d.status=''succeeded''),(select d.status from cron.job_run_details d where d.jobid=j.jobid order by d.start_time desc nulls last,d.runid desc limit 1) from cron.job j where j.jobname=''pothead-preview-menu-v2-reconciliation''' into active,last_success,last_status;
   scheduler:=case when active is null then 'unknown' when not active then 'disabled' when last_success is null then 'unknown' when last_success<t-interval '3 minutes' then 'stale' when last_status='failed' then 'failed' else 'recent' end;
  exception when insufficient_privilege or undefined_table or undefined_column then scheduler:='unknown';last_success:=null;
  end;
 end if;
 q:=q||jsonb_build_object('previewOnly',true,'checkedAt',t,'scheduler',scheduler,'lastSchedulerSuccess',last_success,
 'recoveryEnabled',coalesce((select recovery_enabled from pothead_private.menu_v2_customer_control where singleton),false));
 select jsonb_build_object('previewOnly',true,'checkedAt',t,'lastStartedAt',last_started_at,'lastCompletedAt',last_completed_at,'lastSuccessAt',last_success_at,'lastOutcome',last_outcome,'unfinished',started_seq>completed_seq)
 into strict h from pothead_private.menu_v2_customer_recovery_heartbeat where singleton;
 return jsonb_build_object('queue',q,'heartbeat',h);
end $$;
create function public.pothead_preview_menu_v2_monitor_snapshot(p_token text) returns jsonb
language sql stable security invoker set search_path='' as $$select pothead_private.menu_v2_monitor_snapshot(p_token);$$;
revoke all on function pothead_private.menu_v2_monitor_snapshot(text),public.pothead_preview_menu_v2_monitor_snapshot(text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_monitor_snapshot(text),public.pothead_preview_menu_v2_monitor_snapshot(text) to anon;
commit;
