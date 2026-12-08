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
declare d uuid:='52000000-0000-4000-8000-000000000001';p jsonb;r jsonb;v jsonb;s jsonb;
begin
 r:=public.pothead_preview_menu_v2_stock(d,1);
 if jsonb_array_length(r->'resources')<>6 or r->'budget'->>'ingredient:mac_and_cheese'<>'176' or r->>'priorHolds'<>'false' then raise exception 'incorrect stock read';end if;
 if not exists(select 1 from jsonb_array_elements(r->'resources') x where x->>'key'='ingredient:mac_and_cheese' and x->>'unit'='prepared_oz') then raise exception 'prepared unit missing';end if;
 p:='{"potato":4,"container":4,"ingredient:butter":64,"ingredient:mac_and_cheese":176,"side:side_chips":4,"drink:bottled_water":4}';
 if public.pothead_preview_save_menu_v2_stock(d,1,p) is distinct from r->'budget' then raise exception 'exact owner replay failed';end if;
 begin perform public.pothead_preview_save_menu_v2_stock(d,1,p||'{"potato":5}');raise exception 'changed plan accepted';exception when raise_exception then if sqlerrm<>'PH_STOCK_PLAN_IMMUTABLE' then raise;end if;end;
 begin perform public.pothead_preview_menu_v2_stock(d,2);raise exception 'stale revision read';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2_stock(d,2,p);raise exception 'stale revision save';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
 r:=public.pothead_preview_menu_v2_drop(d);
 select jsonb_object_agg(key,value->'revision') into v from jsonb_each(r->'catalog');
 s:=public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),d,1,v,r->'saved'->'selection');
 if s->>'revision'<>'2' then raise exception 'replacement revision missing';end if;
 r:=public.pothead_preview_menu_v2_stock(d,2);
 if r->'budget' is distinct from 'null'::jsonb then raise exception 'stock incorrectly copied into revision';end if;
 begin perform public.pothead_preview_save_menu_v2_stock(d,2,p-'drink:bottled_water');raise exception 'incomplete budget accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_STOCK_PLAN' then raise;end if;end;
 p:=p||'{"drink:bottled_water":0}';
 r:=public.pothead_preview_save_menu_v2_stock(d,2,p);
 if r->>'drink:bottled_water'<>'0' or r is distinct from public.pothead_preview_menu_v2_stock(d,2)->'budget' then raise exception 'new owner allocation not persisted';end if;
end $$;
reset role;
rollback;
