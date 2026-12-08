\set ON_ERROR_STOP on
begin;
\i database/tests/menu_v2_stock_fixture.sql
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_menu_v2_stock(uuid,integer)','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_save_menu_v2_stock(uuid,integer,jsonb)','EXECUTE') or has_function_privilege('authenticated','pothead_private.menu_v2_hold_stock(uuid,uuid,integer,uuid,jsonb)','EXECUTE') then raise exception 'stock owner grant leak';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_menu_v2_stock('52000000-0000-4000-8000-000000000001',1);raise exception 'nonowner stock read';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2_stock('52000000-0000-4000-8000-000000000001',1,'{}');raise exception 'nonowner stock save';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';p jsonb;r jsonb;
begin
 r:=public.pothead_preview_menu_v2_stock(d,1);
 if jsonb_array_length(r->'resources')<>6 or r->'budget'->>'ingredient:mac_and_cheese'<>'176' or r->>'priorHolds'<>'false' then raise exception 'incorrect stock read';end if;
 if not exists(select 1 from jsonb_array_elements(r->'resources') x where x->>'key'='ingredient:mac_and_cheese' and x->>'unit'='prepared_oz') then raise exception 'prepared unit missing';end if;
 p:='{"potato":4,"container":4,"ingredient:butter":64,"ingredient:mac_and_cheese":176,"side:side_chips":4,"drink:bottled_water":4}';
 if public.pothead_preview_save_menu_v2_stock(d,1,p) is distinct from r->'budget' then raise exception 'exact owner replay failed';end if;
 begin perform public.pothead_preview_save_menu_v2_stock(d,1,p||'{"potato":5}');raise exception 'changed plan accepted';exception when raise_exception then if sqlerrm<>'PH_STOCK_PLAN_IMMUTABLE' then raise;end if;end;
 begin perform public.pothead_preview_menu_v2_stock(d,2);raise exception 'stale revision read';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2_stock(d,2,p);raise exception 'stale revision save';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
end $$;
reset role;
rollback;
