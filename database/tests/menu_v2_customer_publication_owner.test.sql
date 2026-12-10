\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_menu_v2_customer_publication(text,uuid,integer)','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_menu_v2_customer_publication(text,uuid,integer)','EXECUTE') then raise exception 'publication grant leak';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_menu_v2_customer_publication('read','52000000-0000-4000-8000-000000000001',null);raise exception 'nonowner read';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
 begin perform public.pothead_preview_menu_v2_customer_publication('publish','52000000-0000-4000-8000-000000000001',1);raise exception 'nonowner publish';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';r jsonb;
begin
 r:=public.pothead_preview_menu_v2_customer_publication('read',d,null);
 if r->>'state'<>'unpublished' or r->>'planReady'<>'true' or r->>'creationEnabled'<>'false' then raise exception 'initial publication status mismatch';end if;
 begin perform public.pothead_preview_menu_v2_customer_publication('publish',d,1);raise exception 'disabled publication accepted';exception when raise_exception then if sqlerrm<>'PH_V2_CUSTOMER_DISABLED' then raise;end if;end;
end $$;
reset role;
update pothead_private.menu_v2_customer_control set enabled=true;
update pothead_private.drops set sales_open_at=clock_timestamp()-interval '1 hour' where id='52000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';r jsonb;
begin
 r:=public.pothead_preview_menu_v2_customer_publication('publish',d,1);
 if r->>'state'<>'published' or r->>'acceptingOrders'<>'true' or r->>'previewOnly'<>'true' then raise exception 'published status mismatch';end if;
 if public.pothead_preview_menu_v2_customer_publication('publish',d,1) is distinct from r then raise exception 'publish replay mismatch';end if;
end $$;
reset role;
update pothead_private.menu_v2_customer_control set enabled=false;
set local role authenticated;
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';r jsonb;
begin
 r:=public.pothead_preview_menu_v2_customer_publication('close',d,null);
 if r->>'state'<>'closed' or r->>'acceptingOrders'<>'false' then raise exception 'close mismatch';end if;
 if public.pothead_preview_menu_v2_customer_publication('close',d,null) is distinct from r then raise exception 'close replay mismatch';end if;
end $$;
reset role;
rollback;
