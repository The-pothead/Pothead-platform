\set ON_ERROR_STOP on
begin;
-- Disposable local CI only; no HTTP or cron extension calls.
create schema pothead_scheduler_private;
create schema if not exists vault;
create table vault.decrypted_secrets(name text,decrypted_secret text);

create type pothead_scheduler_private.http_header as (field text,value text);
create type pothead_scheduler_private.http_request as (method text,uri text,headers pothead_scheduler_private.http_header[],content_type text,content text);
create type pothead_scheduler_private.http_response as (status integer,content text);
create function pothead_scheduler_private.http_header(text,text) returns pothead_scheduler_private.http_header language sql immutable as $$select row($1,$2)::pothead_scheduler_private.http_header$$;
create function pothead_scheduler_private.http(p pothead_scheduler_private.http_request) returns pothead_scheduler_private.http_response language plpgsql as $$
begin
 if p.uri<>'https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-customer-sandbox' or p.method<>'POST' then raise exception 'unexpected fixture target';end if;
 return row(200,current_setting('pothead.fixture_response'))::pothead_scheduler_private.http_response;
end $$;

create schema if not exists cron;
create table cron.job(jobid bigint generated always as identity primary key,jobname text unique,schedule text,command text,username text default 'postgres',active boolean default true);
create function cron.schedule(text,text,text) returns bigint language sql as $$insert into cron.job(jobname,schedule,command) values ($1,$2,$3) returning jobid$$;
create function cron.alter_job(job_id bigint,active boolean) returns void language sql as $$update cron.job set active=$2 where jobid=$1$$;
insert into cron.job(jobname,schedule,command) values ('pothead-preview-commerce','*/5 * * * *','legacy_fixture');
update pothead_private.menu_v2_customer_control set recovery_enabled=true,refund_enabled=false;
savepoint enabled_recovery;
\set ON_ERROR_STOP off
\ir ../ops/preview_customer_scheduler_install_preflight.sql
\set rejection_state :SQLSTATE
\set ON_ERROR_STOP on
rollback to savepoint enabled_recovery;
select :'rejection_state' = 'P0001' as guard_rejected \gset
\if :guard_rejected
\else
 do $$ begin raise exception 'installer guard did not reject enabled_recovery';end $$;
\endif
update pothead_private.menu_v2_customer_control set recovery_enabled=false,refund_enabled=true;
savepoint enabled_refund;
\set ON_ERROR_STOP off
\ir ../ops/preview_customer_scheduler_install_preflight.sql
\set rejection_state :SQLSTATE
\set ON_ERROR_STOP on
rollback to savepoint enabled_refund;
select :'rejection_state' = 'P0001' as guard_rejected \gset
\if :guard_rejected
\else
 do $$ begin raise exception 'installer guard did not reject enabled_refund';end $$;
\endif
update pothead_private.menu_v2_customer_control set recovery_enabled=false,refund_enabled=false;
\ir ../ops/preview_customer_scheduler_install_core.sql
savepoint duplicate_install;
\set ON_ERROR_STOP off
\ir ../ops/preview_customer_scheduler_install_preflight.sql
\set rejection_state :SQLSTATE
\set ON_ERROR_STOP on
rollback to savepoint duplicate_install;
select :'rejection_state' = 'P0001' as guard_rejected \gset
\if :guard_rejected
\else
 do $$ begin raise exception 'installer guard did not reject duplicate_install';end $$;
\endif

do $$ begin
 if not exists(select 1 from cron.job where jobname='pothead-preview-menu-v2-reconciliation' and not active and schedule='* * * * *') or not exists(select 1 from cron.job where jobname='pothead-preview-commerce' and active and command='legacy_fixture') then raise exception 'scheduler install changed wrong job';end if;
 if not exists(select 1 from pothead_scheduler_private.menu_v2_health where singleton and last_result='not_started' and not probe_verified and last_success_at is null) then raise exception 'installer invoked worker or modified health';end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_control where singleton and not recovery_enabled and not refund_enabled) then raise exception 'installer changed payment gates';end if;
 if not exists(select 1 from pg_class where oid=to_regclass('pothead_scheduler_private.menu_v2_health') and relrowsecurity) then raise exception 'health RLS missing';end if;
 if position('n_completed between 0 and 2' in pg_get_functiondef(to_regprocedure('pothead_scheduler_private.menu_v2_tick(boolean)')))=0 then raise exception 'wrong installed contract';end if;
 raise notice 'PAY-08 PASS: fresh scheduler core installs inactive, no invocation, legacy schedule and payment gates preserved';
end $$;
-- Run exact installed scheduler with fake transport to prove safe failure/restart behavior.
do $$ declare outcome text; before_health timestamptz;begin
 outcome:=pothead_scheduler_private.menu_v2_tick(false);
 if outcome is distinct from 'gate_blocked' then raise exception 'closed recovery gate not respected';end if;
 update pothead_private.menu_v2_customer_control set recovery_enabled=true;
 outcome:=pothead_scheduler_private.menu_v2_tick(false);
 if outcome is distinct from 'probe_required' then raise exception 'unprobed worker ran';end if;
 outcome:=pothead_scheduler_private.menu_v2_tick(true);
 if outcome is distinct from 'credential_required' then raise exception 'missing credential accepted';end if;
 insert into vault.decrypted_secrets values ('pothead_menu_v2_customer_worker',repeat('a',64));
 perform set_config('pothead.fixture_response','{"ok":true,"stripeVerified":true,"databaseVerified":true,"edgeEnabled":true,"refundSubmissionEnabled":false}',true);
 outcome:=pothead_scheduler_private.menu_v2_tick(true);
 if outcome is distinct from 'probe_ok' then raise exception 'probe rejected';end if;
 perform set_config('pothead.fixture_response','invalid_json',true);
 outcome:=pothead_scheduler_private.menu_v2_tick(false);
 if outcome is distinct from 'transport_uncertain' then raise exception 'invalid response not uncertain';end if;
 select last_checked_at into before_health from pothead_scheduler_private.menu_v2_health;
 if not exists(select 1 from pothead_scheduler_private.menu_v2_health where consecutive_failures=1 and next_allowed_at>clock_timestamp()+interval '7 minutes') then raise exception 'cooldown missing';end if;
 outcome:=pothead_scheduler_private.menu_v2_tick(false);
 if outcome is distinct from 'cooldown' then raise exception 'cooldown bypassed';end if;
 if not exists(select 1 from pothead_scheduler_private.menu_v2_health where last_checked_at=before_health and consecutive_failures=1) then raise exception 'cooldown modified health';end if;
 -- Accelerate fixture time only, never do this to hosted health.
 update pothead_scheduler_private.menu_v2_health set next_allowed_at=clock_timestamp()-interval '1 second';
 perform set_config('pothead.fixture_response','{"ok":true,"payment":{"completed":2,"reviews":0,"failed":0},"refund":{"processed":0,"state":"idle"}}',true);
 outcome:=pothead_scheduler_private.menu_v2_tick(false);
 if outcome is distinct from 'tick_ok' then raise exception 'restart failed';end if;
 if not exists(select 1 from pothead_scheduler_private.menu_v2_health where consecutive_failures=0 and next_allowed_at is null and last_completed=2 and probe_verified) then raise exception 'restart health incorrect';end if;
 raise notice 'PAY-08 PASS: install guards, missing credential, probe, uncertainty cooldown and resumed two-completion tick';
end $$;
rollback;
