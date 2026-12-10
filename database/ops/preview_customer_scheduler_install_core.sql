-- Execute only inside the reviewed install wrapper's transaction, or isolated CI.
-- Existing private HTTP schema, Vault and cron required. No credential provisioning or invocation.
do $$ begin
 if current_user<>'postgres' then raise exception 'PH_SCHEDULER_OPERATOR_REQUIRED';end if;
 if to_regnamespace('pothead_scheduler_private') is null then raise exception 'PH_SCHEDULER_SCHEMA_REQUIRED';end if;
 if to_regclass('pothead_scheduler_private.menu_v2_health') is not null or to_regprocedure('pothead_scheduler_private.menu_v2_tick(boolean)') is not null or exists(select 1 from cron.job where jobname='pothead-preview-menu-v2-reconciliation') then raise exception 'PH_SCHEDULER_ALREADY_INSTALLED';end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_control where singleton and not recovery_enabled and not refund_enabled) then raise exception 'PH_SCHEDULER_INSTALL_GATES';end if;
end $$;
revoke all on schema pothead_scheduler_private from public,anon,authenticated,service_role;
create table pothead_scheduler_private.menu_v2_health(
 singleton boolean primary key default true check(singleton),
 last_checked_at timestamptz,last_success_at timestamptz,last_result text not null default 'not_started',
 last_http_status integer,consecutive_failures integer not null default 0,next_allowed_at timestamptz,
 probe_verified boolean not null default false,last_completed integer,last_reviews integer,last_failed integer
);
alter table pothead_scheduler_private.menu_v2_health enable row level security;
revoke all on table pothead_scheduler_private.menu_v2_health from public,anon,authenticated,service_role;
insert into pothead_scheduler_private.menu_v2_health default values;
CREATE OR REPLACE FUNCTION pothead_scheduler_private.menu_v2_tick(p_probe boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare token text; response pothead_scheduler_private.http_response; payload jsonb;
 outcome text; http_status integer; n_completed integer; n_reviews integer; n_failed integer; uncertain boolean := false;
begin
 if not pg_try_advisory_xact_lock(520052,1) then return 'overlap_skipped'; end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_control where singleton and recovery_enabled and not refund_enabled) then
  update pothead_scheduler_private.menu_v2_health set last_checked_at=clock_timestamp(),last_result='gate_blocked',probe_verified=false where singleton;
  return 'gate_blocked';
 end if;
 if not p_probe and not exists(select 1 from pothead_scheduler_private.menu_v2_health where singleton and probe_verified) then return 'probe_required'; end if;
 if exists(select 1 from pothead_scheduler_private.menu_v2_health where singleton and next_allowed_at>clock_timestamp()) then return 'cooldown'; end if;
 select decrypted_secret into token from vault.decrypted_secrets where name='pothead_menu_v2_customer_worker';
 if token is null or token !~ '^[a-f0-9]{64}$' then
  update pothead_scheduler_private.menu_v2_health set last_checked_at=clock_timestamp(),last_result='credential_required',probe_verified=false where singleton;
  return 'credential_required';
 end if;
 begin
  perform set_config('http.curlopt_connecttimeout_ms','5000',true);
  perform set_config('http.curlopt_timeout_ms','55000',true);
  select * into response from pothead_scheduler_private.http((
    'POST','https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-customer-sandbox',
    array[pothead_scheduler_private.http_header('Authorization','Bearer '||token),pothead_scheduler_private.http_header('Accept','application/json')],
    'application/json',case when p_probe then '{"action":"probe"}' else '{"action":"tick"}' end
  )::pothead_scheduler_private.http_request);
  http_status:=response.status;
  if http_status=200 then
   payload:=response.content::jsonb;
   if p_probe then
    outcome:=case when payload @> '{"ok":true,"stripeVerified":true,"databaseVerified":true,"edgeEnabled":true,"refundSubmissionEnabled":false}'::jsonb then 'probe_ok' else 'probe_failed' end;
   else
    n_completed:=(payload#>>'{payment,completed}')::integer;
    n_reviews:=(payload#>>'{payment,reviews}')::integer;
    n_failed:=(payload#>>'{payment,failed}')::integer;
    outcome:=case when payload @> '{"ok":true,"refund":{"processed":0,"state":"idle"}}'::jsonb and n_reviews=0 and n_failed=0 and n_completed between 0 and 2 then 'tick_ok' else 'worker_review' end;
   end if;
  else
   outcome:='http_failure';
   uncertain:=http_status>=500 or http_status between 300 and 399;
  end if;
 exception when others then
  outcome:='transport_uncertain'; uncertain:=true;
 end;
 token:=null; payload:=null;
 update pothead_scheduler_private.menu_v2_health set last_checked_at=clock_timestamp(),last_result=outcome,last_http_status=http_status,
  last_success_at=case when outcome in ('probe_ok','tick_ok') then clock_timestamp() else last_success_at end,
  consecutive_failures=case when outcome in ('probe_ok','tick_ok') then 0 else consecutive_failures+1 end,
  probe_verified=case when p_probe then outcome='probe_ok' when outcome='worker_review' or http_status in (401,403) then false else probe_verified end,
  next_allowed_at=case when uncertain then clock_timestamp()+interval '8 minutes' else null end,
  last_completed=n_completed,last_reviews=n_reviews,last_failed=n_failed where singleton;
 return outcome;
end $function$;
revoke all on function pothead_scheduler_private.menu_v2_tick(boolean) from public,anon,authenticated,service_role;
do $$ declare jid bigint;begin
 jid:=cron.schedule('pothead-preview-menu-v2-reconciliation','* * * * *','select pothead_scheduler_private.menu_v2_tick(false);');
 perform cron.alter_job(job_id:=jid,active:=false);
 if not exists(select 1 from cron.job where jobid=jid and jobname='pothead-preview-menu-v2-reconciliation' and schedule='* * * * *' and username='postgres' and command='select pothead_scheduler_private.menu_v2_tick(false);' and not active) then raise exception 'PH_SCHEDULER_INSTALL_VERIFY';end if;
 if exists(select 1 from pg_roles where rolname in ('anon','authenticated','service_role') and (has_schema_privilege(oid,'pothead_scheduler_private','USAGE') or has_function_privilege(oid,'pothead_scheduler_private.menu_v2_tick(boolean)','EXECUTE') or has_table_privilege(oid,'pothead_scheduler_private.menu_v2_health','SELECT,INSERT,UPDATE,DELETE'))) then raise exception 'PH_SCHEDULER_GRANT_MISMATCH';end if;
end $$;
