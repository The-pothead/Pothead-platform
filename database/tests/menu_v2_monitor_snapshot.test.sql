\set ON_ERROR_STOP on
begin;
-- Disposable CI only. No real monitor token.
do $$ begin
 if has_table_privilege('anon','pothead_private.menu_v2_monitor_credential','SELECT') or has_table_privilege('anon','pothead_private.menu_v2_customer_payment_jobs','SELECT') or has_function_privilege('anon','public.pothead_menu_v2_customer_recovery_worker(text,jsonb)','EXECUTE') or has_function_privilege('anon','public.pothead_menu_v2_customer_heartbeat_start()','EXECUTE') or has_function_privilege('anon','public.pothead_preview_menu_v2_customer_recovery_health()','EXECUTE') or has_function_privilege('authenticated','public.pothead_preview_menu_v2_monitor_snapshot(text)','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_menu_v2_monitor_snapshot(text)','EXECUTE') then raise exception 'monitor permission leak';end if;
end $$;
set local role anon;
do $$ begin
 begin perform public.pothead_preview_menu_v2_monitor_snapshot(repeat('a',64));raise exception 'unprovisioned access';exception when raise_exception then if sqlerrm<>'PH_MONITOR_DENIED' then raise;end if;end;
end $$;
reset role;
update pothead_private.preview_gate set enabled=true;
insert into pothead_private.menu_v2_monitor_credential(token_digest,expires_at) values(pg_catalog.sha256(pg_catalog.convert_to(repeat('a',64),'UTF8')),statement_timestamp()+interval '1 hour');
set local role anon;
do $$ declare r jsonb;begin
 for i in 1..3 loop
 begin perform public.pothead_preview_menu_v2_monitor_snapshot(case i when 1 then null when 2 then repeat('b',64) else 'invalid' end);raise exception 'bad token accepted';exception when raise_exception then if sqlerrm<>'PH_MONITOR_DENIED' then raise;end if;end;
 end loop;
 r:=public.pothead_preview_menu_v2_monitor_snapshot(repeat('a',64));
 if (select count(*) from jsonb_object_keys(r))<>2 or (select count(*) from jsonb_object_keys(r->'queue'))<>12 or (select count(*) from jsonb_object_keys(r->'heartbeat'))<>7 or r->'queue'->>'previewOnly' is distinct from 'true' or r->'heartbeat'->>'previewOnly' is distinct from 'true' or r->'queue'->>'checkedAt' is distinct from r->'heartbeat'->>'checkedAt' or r::text like '%token_digest%' or r::text like '%lease_token%' then raise exception 'monitor projection mismatch';end if;
end $$;
reset role;
update pothead_private.menu_v2_monitor_credential set expires_at=statement_timestamp()-interval '1 second';
set local role anon;
do $$ begin
 begin perform public.pothead_preview_menu_v2_monitor_snapshot(repeat('a',64));raise exception 'expired token accepted';exception when raise_exception then if sqlerrm<>'PH_MONITOR_DENIED' then raise;end if;end;
end $$;
reset role;
delete from pothead_private.menu_v2_monitor_credential;
set local role anon;
do $$ begin
 begin perform public.pothead_preview_menu_v2_monitor_snapshot(repeat('a',64));raise exception 'revoked token accepted';exception when raise_exception then if sqlerrm<>'PH_MONITOR_DENIED' then raise;end if;end;
end $$;
reset role;
rollback;
