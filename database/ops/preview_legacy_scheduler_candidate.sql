-- WITHDRAWN from hosted deployment. Retained only as an isolated CI regression fixture.
-- Upstream pgsql-http 1.6.0 automatically follows redirects; custom capability header risk.
-- This check prevents accidental execution by ordinary operator scripts.
do $$ begin
 if current_setting('pothead.legacy_transport_fixture',true) is distinct from 'isolated-ci' then raise exception 'PH_LEGACY_SQL_TRANSPORT_WITHDRAWN';end if;
end $$;
-- Candidate only. Do not apply to hosted preview without separate approval.
-- Requires existing private HTTP schema; never installs/activates a cron job.
-- Existing legacy dispatcher is intentionally untouched. No credential rotation.
-- Before any invocation, operator must verify project, pause the exact old job,
-- confirm in-flight work drained and approve supervised probe/tick.
do $$ begin
 if current_user<>'postgres' or not exists(select 1 from pg_namespace where nspname='pothead_scheduler_private' and pg_get_userbyid(nspowner)='postgres') then raise exception 'PH_LEGACY_PRIVATE_SCHEMA_REQUIRED';end if;
 if exists(select 1 from pg_roles where rolname in ('anon','authenticated','service_role') and has_schema_privilege(oid,'pothead_scheduler_private','USAGE')) then raise exception 'PH_LEGACY_SCHEMA_GRANT';end if;
end $$;
create table pothead_scheduler_private.legacy_health(
 singleton boolean primary key default true check(singleton),
 last_checked_at timestamptz,last_success_at timestamptz,last_result text not null default 'not_started',
 last_http_status integer,probe_verified boolean not null default false,
 consecutive_failures integer not null default 0,next_allowed_at timestamptz
);
alter table pothead_scheduler_private.legacy_health enable row level security;
revoke all on table pothead_scheduler_private.legacy_health from public,anon,authenticated,service_role;
insert into pothead_scheduler_private.legacy_health default values;

-- Pure classifier. An HTTP 200 is not evidence that every suboperation succeeded.
-- Conservatively classify unknown fields/states as attention; never persist payload.
create function pothead_scheduler_private.legacy_response_class(p jsonb,probe boolean) returns text
language plpgsql immutable security invoker set search_path='pg_catalog' as $$
declare n jsonb; key text; item jsonb; s text;
begin
 if jsonb_typeof(p) is distinct from 'object' or p->'ok' is distinct from 'true'::jsonb then return 'response_review';end if;
 if probe then
  if p @> '{"stripeAccountVerified":true,"databaseVerified":true,"signingSecretConfigured":true}'::jsonb then return 'probe_ok';end if;
  return 'response_review';
 end if;
 n:=p->'notifications';
 if jsonb_typeof(n) is distinct from 'object' or not(n ?& array['reminderCount','rehearsal','testSend','smsRehearsal','waitlistRehearsal','waitlistTestSend']) or n ? 'state' then return 'response_review';end if;
 if n->'reminderCount'<>'null'::jsonb and (jsonb_typeof(n->'reminderCount') is distinct from 'number' or coalesce(n->>'reminderCount','') !~ '^[0-9]{1,9}$') then return 'response_review';end if;
 foreach key in array array['rehearsal','testSend','smsRehearsal','waitlistRehearsal','waitlistTestSend'] loop
  item:=n->key;
  if item='null'::jsonb then continue;end if;
  if jsonb_typeof(item) is distinct from 'object' then return 'response_review';end if;
  s:=item->>'state';
  if s is null or (key in ('testSend','waitlistTestSend') and s not in ('idle','accepted')) or (key not in ('testSend','waitlistTestSend') and s not in ('idle','rendered','suppressed')) then return 'response_review';end if;
 end loop;
 if p->'idle'='true'::jsonb then
  if p ?| array['discovery','payments','refunds','audit'] then return 'response_review';end if;
  return 'tick_ok';
 end if;
 if not(p ?& array['discovery','payments','refunds','audit']) then return 'response_review';end if;
 if p->'discovery'<>'null'::jsonb and p->>'discovery' is distinct from 'candidate_queued' then return 'response_review';end if;
 if jsonb_typeof(p->'payments') is distinct from 'object' or not((p->'payments') @> '{"failed":0,"reviews":0}'::jsonb) or coalesce(p#>>'{payments,completed}','') !~ '^[0-2]$' or jsonb_typeof(p#>'{payments,completed}') is distinct from 'number' then return 'response_review';end if;
 if jsonb_typeof(p->'refunds') is distinct from 'object' or coalesce(p#>>'{refunds,state}','') not in ('disabled','idle','succeeded') then return 'response_review';end if;
 if jsonb_typeof(p->'audit') is distinct from 'object' or coalesce(p#>>'{audit,decision}','') not in ('disabled','idle','matched') then return 'response_review';end if;
 return 'tick_ok';
end $$;
revoke all on function pothead_scheduler_private.legacy_response_class(jsonb,boolean) from public,anon,authenticated,service_role;

create function pothead_scheduler_private.legacy_tick(p_probe boolean default false) returns text
language plpgsql volatile security invoker set search_path='pg_catalog' as $$
declare token text; r pothead_scheduler_private.http_response; outcome text; status_code integer; uncertain boolean:=false;
begin
 if not pg_try_advisory_xact_lock(520052,2) then return 'overlap_skipped';end if;
 -- Fail closed if old job absent, modified, or still active; no double dispatch.
 if not exists(select 1 from cron.job where jobname='pothead-preview-commerce' and username='postgres' and schedule='*/5 * * * *' and command='select pothead_private.dispatch_edge(false);' and not active) then return 'legacy_job_not_paused';end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and worker_enabled and edge_scheduler_enabled) then return 'gate_blocked';end if;
 if exists(select 1 from pothead_scheduler_private.legacy_health where singleton and next_allowed_at>clock_timestamp()) then return 'cooldown';end if;
 if not p_probe and not exists(select 1 from pothead_scheduler_private.legacy_health where singleton and probe_verified) then return 'probe_required';end if;
 select decrypted_secret into token from vault.decrypted_secrets where name='pothead_preview_edge_scheduler';
 if token is null or token !~ '^[a-f0-9]{64}$' or not exists(select 1 from pothead_private.commerce_control where singleton and edge_scheduler_digest=encode(sha256(convert_to(token,'UTF8')),'hex')) then
  update pothead_scheduler_private.legacy_health set last_checked_at=clock_timestamp(),last_result='credential_required',probe_verified=false where singleton;
  return 'credential_required';
 end if;
 begin
  perform set_config('http.curlopt_connecttimeout_ms','5000',true);
  perform set_config('http.curlopt_timeout_ms','60000',true);
  select * into r from pothead_scheduler_private.http((
   'POST','https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-commerce-sandbox',
   array[pothead_scheduler_private.http_header('x-pothead-scheduler-key',token),pothead_scheduler_private.http_header('Accept','application/json')],
   'application/json',case when p_probe then '{"action":"probe"}' else '{"action":"tick"}' end
  )::pothead_scheduler_private.http_request);
  status_code:=r.status;
  if status_code=200 then
   if octet_length(r.content)>32768 then raise exception 'PH_LEGACY_RESPONSE_TOO_LARGE';end if;
   outcome:=pothead_scheduler_private.legacy_response_class(r.content::jsonb,p_probe);
  else
   outcome:='http_failure';uncertain:=status_code is null or status_code>=500 or status_code between 300 and 399;
  end if;
 exception when others then outcome:='transport_uncertain';uncertain:=true;
 end;
 token:=null;r:=null;
 update pothead_scheduler_private.legacy_health set last_checked_at=clock_timestamp(),last_result=outcome,last_http_status=status_code,
 last_success_at=case when outcome in ('probe_ok','tick_ok') then clock_timestamp() else last_success_at end,
 consecutive_failures=case when outcome in ('probe_ok','tick_ok') then 0 else consecutive_failures+1 end,
 probe_verified=case when p_probe then outcome='probe_ok' when outcome='response_review' or status_code in (401,403) then false else probe_verified end,
 next_allowed_at=case when uncertain then clock_timestamp()+interval '8 minutes' else null end where singleton;
 return outcome;
end $$;
revoke all on function pothead_scheduler_private.legacy_tick(boolean) from public,anon,authenticated,service_role;
