\set ON_ERROR_STOP on
begin;
-- Disposable CI only. No real HTTP, Vault, provider operations or cron activation.
create schema pothead_scheduler_private;
revoke all on schema pothead_scheduler_private from public,anon,authenticated,service_role;
create schema if not exists vault;
create table vault.decrypted_secrets(name text,decrypted_secret text);
insert into vault.decrypted_secrets values ('pothead_preview_edge_scheduler',repeat('b',64));
create type pothead_scheduler_private.http_header as (field text,value text);
create type pothead_scheduler_private.http_request as (method text,uri text,headers pothead_scheduler_private.http_header[],content_type text,content text);
create type pothead_scheduler_private.http_response as (status integer,content text);
create function pothead_scheduler_private.http_header(text,text) returns pothead_scheduler_private.http_header language sql immutable as $$select row($1,$2)::pothead_scheduler_private.http_header$$;
create function pothead_scheduler_private.http(p pothead_scheduler_private.http_request) returns pothead_scheduler_private.http_response language plpgsql as $$
begin
 if p.uri<>'https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-commerce-sandbox' or p.method<>'POST' or (p.headers[1]).field<>'x-pothead-scheduler-key' or (p.headers[1]).value<>repeat('b',64) then raise exception 'wrong fixture request';end if;
 return row(200,current_setting('pothead.legacy_fixture_response'))::pothead_scheduler_private.http_response;
end $$;
create schema if not exists cron;
create table cron.job(jobname text primary key,schedule text,command text,username text,active boolean);
insert into cron.job values ('pothead-preview-commerce','*/5 * * * *','select pothead_private.dispatch_edge(false);','postgres',true),('pothead-preview-menu-v2-reconciliation','* * * * *','customer_fixture','postgres',true);
update pothead_private.preview_gate set enabled=true;
update pothead_private.commerce_control set worker_enabled=true,edge_scheduler_enabled=true,edge_scheduler_digest=encode(sha256(convert_to(repeat('b',64),'UTF8')),'hex') where singleton;
select set_config('pothead.legacy_transport_fixture','isolated-ci',true);
\ir ../ops/preview_legacy_scheduler_candidate.sql
do $$ declare result text; idle jsonb; work jsonb; begin
 idle:='{"ok":true,"idle":true,"notifications":{"reminderCount":0,"rehearsal":{"state":"idle"},"testSend":{"state":"idle"},"smsRehearsal":null,"waitlistRehearsal":null,"waitlistTestSend":{"state":"idle"}}}';
 work:=(idle-'idle')||'{"discovery":null,"payments":{"scheduled":2,"completed":2,"reviews":0,"failed":0},"refunds":{"processed":0,"state":"idle"},"audit":{"processed":1,"decision":"matched"}}';
 if pothead_scheduler_private.legacy_response_class(idle,false)<>'tick_ok' or pothead_scheduler_private.legacy_response_class(work,false)<>'tick_ok' then raise exception 'valid response rejected';end if;
 if pothead_scheduler_private.legacy_response_class(jsonb_set(work,'{audit,decision}','"review"'),false)<>'response_review' or pothead_scheduler_private.legacy_response_class(jsonb_set(idle,'{notifications,testSend,state}','"retry"'),false)<>'response_review' or pothead_scheduler_private.legacy_response_class(jsonb_set(work,'{payments,reviews}','1'),false)<>'response_review' or pothead_scheduler_private.legacy_response_class('{"ok":true}',false)<>'response_review' then raise exception 'review masked';end if;
 result:=pothead_scheduler_private.legacy_tick(true);
 if result is distinct from 'legacy_job_not_paused' then raise exception 'double dispatch guard failed';end if;
 update cron.job set active=false where jobname='pothead-preview-commerce';
 result:=pothead_scheduler_private.legacy_tick(false);
 if result is distinct from 'probe_required' then raise exception 'probe guard failed';end if;
 perform set_config('pothead.legacy_fixture_response','{"ok":true,"stripeAccountVerified":true,"databaseVerified":true,"signingSecretConfigured":true}',true);
 result:=pothead_scheduler_private.legacy_tick(true);
 if result is distinct from 'probe_ok' then raise exception 'probe failed: %',result;end if;
 perform set_config('pothead.legacy_fixture_response',work::text,true);
 result:=pothead_scheduler_private.legacy_tick(false);
 if result is distinct from 'tick_ok' then raise exception 'tick failed: %',result;end if;
 perform set_config('pothead.legacy_fixture_response','invalid_json',true);
 result:=pothead_scheduler_private.legacy_tick(false);
 if result is distinct from 'transport_uncertain' then raise exception 'uncertain response not detected';end if;
 result:=pothead_scheduler_private.legacy_tick(false);
 if result is distinct from 'cooldown' then raise exception 'cooldown bypass';end if;
 if not exists(select 1 from cron.job where jobname='pothead-preview-menu-v2-reconciliation' and active and command='customer_fixture') then raise exception 'customer scheduler changed';end if;
 if exists(select 1 from pg_roles where rolname in ('anon','authenticated','service_role') and (has_function_privilege(oid,'pothead_scheduler_private.legacy_tick(boolean)','EXECUTE') or has_table_privilege(oid,'pothead_scheduler_private.legacy_health','SELECT'))) then raise exception 'legacy permissions regression';end if;
 raise notice 'PAY-01 PASS: legacy private transport classifier, overlap cutover guard, probe, cooldown and customer scheduler preservation';
end $$;
rollback;
