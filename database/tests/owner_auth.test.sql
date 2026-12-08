\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id,not_after) values
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001',null),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000002',null),
 ('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000001',now()-interval '1 minute');
insert into pothead_private.owner_account(user_id) values ('00000000-0000-4000-8000-000000000001');
do $$
declare r text;
begin
  foreach r in array array['anon','service_role'] loop
    if has_function_privilege(r,'public.pothead_owner_session()','EXECUTE') or has_function_privilege(r,'pothead_private.owner_session()','EXECUTE') then raise exception 'unexpected execute grant: %',r; end if;
  end loop;
  if not has_function_privilege('authenticated','public.pothead_owner_session()','EXECUTE') then raise exception 'authenticated missing narrow grant'; end if;
  if exists(select 1 from pg_tables t where t.schemaname='pothead_private' and (has_table_privilege('authenticated',format('%I.%I',t.schemaname,t.tablename),'SELECT') or has_table_privilege('authenticated',format('%I.%I',t.schemaname,t.tablename),'INSERT') or has_table_privilege('authenticated',format('%I.%I',t.schemaname,t.tablename),'UPDATE') or has_table_privilege('authenticated',format('%I.%I',t.schemaname,t.tablename),'DELETE'))) then raise exception 'private table grant leaked'; end if;
  raise notice 'PH-013 PASS: only authenticated can invoke boolean RPC; no private table privileges';
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ begin if public.pothead_owner_session() is distinct from true then raise exception 'owner denied'; end if; raise notice 'PH-013 PASS: approved active owner'; end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012","user_metadata":{"role":"owner"}}',true);
do $$ begin if public.pothead_owner_session() is distinct from false then raise exception 'non-owner accepted'; end if; raise notice 'PH-013 PASS: non-owner and forged user metadata denied'; end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":true,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ begin if public.pothead_owner_session() is distinct from false then raise exception 'anonymous accepted'; end if; raise notice 'PH-013 PASS: anonymous authenticated-role identity denied'; end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000013"}',true);
do $$ begin if public.pothead_owner_session() is distinct from false then raise exception 'expired session accepted'; end if; raise notice 'PH-013 PASS: time-expired session denied'; end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin if public.pothead_owner_session() is distinct from false then raise exception 'mismatched session accepted'; end if; raise notice 'PH-013 PASS: session must belong to owner'; end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001"}',true);
do $$ begin if public.pothead_owner_session() is distinct from false then raise exception 'missing session accepted'; end if; raise notice 'PH-013 PASS: missing session denied'; end $$;
reset role;
delete from auth.sessions where id='00000000-0000-4000-8000-000000000011';
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ begin if public.pothead_owner_session() is distinct from false then raise exception 'revoked session accepted'; end if; raise notice 'PH-013 PASS: removed session denied'; end $$;
reset role;
rollback;
