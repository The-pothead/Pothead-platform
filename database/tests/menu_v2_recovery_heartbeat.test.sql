\set ON_ERROR_STOP on
begin;
update pothead_private.preview_gate set enabled=true;
update pothead_private.menu_v2_customer_control set recovery_enabled=true;
do $$ declare a text;b text;c text;r pothead_private.menu_v2_customer_recovery_heartbeat%rowtype;
begin
 if has_table_privilege('authenticated','pothead_private.menu_v2_customer_recovery_heartbeat','SELECT') or has_table_privilege('service_role','pothead_private.menu_v2_customer_recovery_heartbeat','UPDATE') or has_function_privilege('authenticated','public.pothead_menu_v2_customer_heartbeat_start()','EXECUTE') or has_function_privilege('anon','public.pothead_preview_menu_v2_customer_heartbeat_read()','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_menu_v2_customer_heartbeat_read()','EXECUTE') then raise exception 'heartbeat grant mismatch';end if;
 a:=public.pothead_menu_v2_customer_heartbeat_start();b:=public.pothead_menu_v2_customer_heartbeat_start();
 if a<>'1' or b<>'2' or not public.pothead_menu_v2_customer_heartbeat_finish(b,true) or public.pothead_menu_v2_customer_heartbeat_finish(a,false) or public.pothead_menu_v2_customer_heartbeat_finish(b,false) or public.pothead_menu_v2_customer_heartbeat_finish('99',true) then raise exception 'heartbeat fencing failed';end if;
 c:=public.pothead_menu_v2_customer_heartbeat_start();
 if not public.pothead_menu_v2_customer_heartbeat_finish(c,false) then raise exception 'heartbeat failure missing';end if;
 select * into strict r from pothead_private.menu_v2_customer_recovery_heartbeat where singleton;
 if r.completed_seq<>3 or r.last_outcome<>'failed' or r.last_success_at is null or r.last_completed_at<r.last_success_at then raise exception 'heartbeat evidence mismatch';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_menu_v2_customer_heartbeat_read();raise exception 'nonowner heartbeat';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ declare r jsonb;begin
 r:=public.pothead_preview_menu_v2_customer_heartbeat_read();
 if r->>'lastOutcome'<>'failed' or r->>'unfinished'<>'false' or r->>'lastSuccessAt' is null or (select count(*) from jsonb_object_keys(r))<>7 then raise exception 'heartbeat projection mismatch';end if;
end $$;
reset role;
rollback;
