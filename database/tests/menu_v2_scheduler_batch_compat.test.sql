\set ON_ERROR_STOP on
begin;
-- CI only: substitute a local HTTP adapter and fake Vault view; no network.
create schema pothead_scheduler_private;
create schema if not exists vault;
create table vault.decrypted_secrets(name text,decrypted_secret text);
insert into vault.decrypted_secrets values ('pothead_menu_v2_customer_worker',repeat('a',64));
create type pothead_scheduler_private.http_header as (field text,value text);
create type pothead_scheduler_private.http_request as (method text,uri text,headers pothead_scheduler_private.http_header[],content_type text,content text);
create type pothead_scheduler_private.http_response as (status integer,content text);
create function pothead_scheduler_private.http_header(text,text) returns pothead_scheduler_private.http_header language sql immutable as $$select row($1,$2)::pothead_scheduler_private.http_header$$;
create function pothead_scheduler_private.http(p pothead_scheduler_private.http_request) returns pothead_scheduler_private.http_response language plpgsql as $$
begin
 if p.uri<>'https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-customer-sandbox' or p.method<>'POST' then raise exception 'unexpected fixture target';end if;
 return row(200,current_setting('pothead.fixture_response'))::pothead_scheduler_private.http_response;
end $$;
create table pothead_scheduler_private.menu_v2_health(singleton boolean primary key default true,last_checked_at timestamptz,last_success_at timestamptz,last_result text not null default 'not_started',last_http_status integer,consecutive_failures integer not null default 0,next_allowed_at timestamptz,probe_verified boolean not null default false,last_completed integer,last_reviews integer,last_failed integer);
insert into pothead_scheduler_private.menu_v2_health default values;
\ir menu_v2_scheduler_original_fixture.sql
revoke all on schema pothead_scheduler_private from public,anon,authenticated,service_role;
revoke all on function pothead_scheduler_private.menu_v2_tick(boolean) from public,anon,authenticated,service_role;
update pothead_private.menu_v2_customer_control set recovery_enabled=true,refund_enabled=false;
do $$ declare result text; verified boolean; begin
 perform set_config('pothead.fixture_response','{"ok":true,"stripeVerified":true,"databaseVerified":true,"edgeEnabled":true,"refundSubmissionEnabled":false}',true);
 if pothead_scheduler_private.menu_v2_tick(true)<>'probe_ok' then raise exception 'fixture probe failed';end if;
 perform set_config('pothead.fixture_response','{"ok":true,"payment":{"completed":2,"reviews":0,"failed":0},"refund":{"processed":0,"state":"idle"}}',true);
 result:=pothead_scheduler_private.menu_v2_tick(false);
 select probe_verified into strict verified from pothead_scheduler_private.menu_v2_health;
 if result is distinct from 'worker_review' or verified is distinct from false then raise exception 'original regression not reproduced: result %, probe %',result,verified;end if;
 if pothead_scheduler_private.menu_v2_tick(false)<>'probe_required' then raise exception 'original scheduler did not stop';end if;
end $$;
\ir ../ops/preview_customer_scheduler_batch_compat.sql
do $$ declare i integer;result text;verified boolean;actual integer;begin
 perform set_config('pothead.fixture_response','{"ok":true,"stripeVerified":true,"databaseVerified":true,"edgeEnabled":true,"refundSubmissionEnabled":false}',true);
 if pothead_scheduler_private.menu_v2_tick(true)<>'probe_ok' then raise exception 'patched probe failed';end if;
 for i in 0..2 loop
  perform set_config('pothead.fixture_response',jsonb_build_object('ok',true,'payment',jsonb_build_object('completed',i,'reviews',0,'failed',0),'refund',jsonb_build_object('processed',0,'state','idle'))::text,true);
  result:=pothead_scheduler_private.menu_v2_tick(false);
  select probe_verified,last_completed into strict verified,actual from pothead_scheduler_private.menu_v2_health;
  if result is distinct from 'tick_ok' or verified is distinct from true or actual is distinct from i then raise exception 'valid completion rejected: expected %, actual %, result %, probe %',i,actual,result,verified;end if;
 end loop;
 perform set_config('pothead.fixture_response','{"ok":true,"payment":{"completed":3,"reviews":0,"failed":0},"refund":{"processed":0,"state":"idle"}}',true);
 result:=pothead_scheduler_private.menu_v2_tick(false);
 select probe_verified into strict verified from pothead_scheduler_private.menu_v2_health;
 if result is distinct from 'worker_review' or verified is distinct from false then raise exception 'over-limit response accepted: result %, probe %',result,verified;end if;
 if has_function_privilege('anon','pothead_scheduler_private.menu_v2_tick(boolean)','EXECUTE') or has_function_privilege('authenticated','pothead_scheduler_private.menu_v2_tick(boolean)','EXECUTE') or has_function_privilege('service_role','pothead_scheduler_private.menu_v2_tick(boolean)','EXECUTE') then raise exception 'grant regression';end if;
 raise notice 'PAY-02 PASS: exact original scheduler rejects two completions; patched scheduler accepts 0–2 and rejects 3 without granting access';
end $$;
rollback;
