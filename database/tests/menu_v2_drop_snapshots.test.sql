\set ON_ERROR_STOP on
begin;
update pothead_private.preview_gate set enabled=true;
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_menu_v2_drop(uuid)','EXECUTE') or has_function_privilege('anon','public.pothead_preview_save_menu_v2_drop(uuid,uuid,integer,jsonb,jsonb)','EXECUTE') or has_table_privilege('authenticated','pothead_private.menu_v2_drop_snapshots','INSERT') or has_table_privilege('authenticated','pothead_private.menu_v2_drop_snapshots','SELECT') then raise exception 'drop snapshot grant leak';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_menu_v2_drop('40000000-0000-4000-8000-000000000004');raise exception 'nonowner snapshot read';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),'40000000-0000-4000-8000-000000000004',0,'{}','{}');raise exception 'nonowner snapshot write';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare d uuid:=gen_random_uuid();src uuid:='40000000-0000-4000-8000-000000000004';k uuid:=gen_random_uuid();a text:=to_char((now() at time zone 'America/Chicago')+interval '1 day','YYYY-MM-DD"T"HH24:MI');b text:=to_char((now() at time zone 'America/Chicago')+interval '2 days','YYYY-MM-DD"T"HH24:MI');s text:=to_char((now() at time zone 'America/Chicago')+interval '3 days','YYYY-MM-DD"T"HH24:MI');e text:=to_char((now() at time zone 'America/Chicago')+interval '3 days 100 minutes','YYYY-MM-DD"T"HH24:MI');r jsonb;v jsonb;v2 jsonb;sel jsonb;fixed jsonb;dessert jsonb;before_save jsonb;
begin
 perform public.pothead_preview_create_drop(d,src,'V2 snapshot CI',25,20,5,a,b,s,e);
 r:=public.pothead_preview_menu_v2_drop(d);
 select jsonb_object_agg(key,value->'revision') into v from jsonb_each(r->'catalog');
 sel:='{"recipes":{"classic":4},"toppings":["butter","cheddar","sour_cream","chives"],"sides":[],"drinks":["bottled_water"],"omissions":{},"dessertRevision":null}';
 begin perform public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),d,0,v,sel);raise exception 'missing bacon silently omitted';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_REQUIRED' then raise;end if;end;
 fixed:=jsonb_set(sel,'{omissions}','{"classic":["bacon"]}');
 begin perform public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),d,0,v,jsonb_set(fixed,'{recipes,classic}','26'));raise exception 'limit above capacity accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_MENU_V2' then raise;end if;end;
 begin perform public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),d,0,v,jsonb_set(fixed,'{toppings}','["butter","butter","cheddar","sour_cream","chives"]'));raise exception 'duplicate availability accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_MENU_V2' then raise;end if;end;
 before_save:=public.pothead_preview_save_menu_v2_drop(k,d,0,v,fixed);
 if before_save->>'revision'<>'1' or before_save<>public.pothead_preview_save_menu_v2_drop(k,d,0,v,fixed) then raise exception 'snapshot retry failed';end if;
 begin perform public.pothead_preview_save_menu_v2_drop(k,d,0,v,jsonb_set(fixed,'{recipes,classic}','5'));raise exception 'changed retry accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','classic',1,jsonb_set(r->'catalog'->'recipe:classic'->'payload','{priceCents}','1099'));
 r:=public.pothead_preview_menu_v2_drop(d);
 if r->'saved'->'catalog'->'recipe:classic'->'payload'->>'priceCents'<>'999' or r->'catalog'->'recipe:classic'->'payload'->>'priceCents'<>'1099' then raise exception 'saved price mutated';end if;
 begin perform public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),d,1,v,fixed);raise exception 'stale catalog accepted';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
 select jsonb_object_agg(key,value->'revision') into v2 from jsonb_each(r->'catalog');
 dessert:=jsonb_build_object('label','V2 snapshot CI','dessertName','Test brownie','description','','servingSize','1 slice','allergens','','allergensVerified',false,'servings',5,'photoUrl','');
 perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'drop',d::text,0,dessert);
 begin perform public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),d,1,v2,fixed);raise exception 'stale dessert accepted';exception when raise_exception then if sqlerrm<>'PH_MENU_V2_CONFLICT' then raise;end if;end;
 r:=public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),d,1,v2,jsonb_set(fixed,'{dessertRevision}','1'));
 if r->>'revision'<>'2' or r->'dessert'->'payload'->>'dessertName'<>'Test brownie' then raise exception 'new snapshot missing dessert';end if;
 begin perform public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),src,0,v2,fixed);raise exception 'published drop snapshot accepted';exception when raise_exception then if sqlerrm<>'PH_DRAFT_ONLY' then raise;end if;end;
end $$;
reset role;
do $$ begin
 if not exists(select 1 from pothead_private.menu_v2_drop_snapshots where revision=1 and catalog->'recipe:classic'->'payload'->>'priceCents'='999' and dessert is null) then raise exception 'immutable first snapshot missing';end if;
 if not exists(select 1 from pothead_private.menu_v2_drop_snapshots where revision=2 and catalog->'recipe:classic'->'payload'->>'priceCents'='1099' and dessert->'payload'->>'dessertName'='Test brownie') then raise exception 'second snapshot missing';end if;
end $$;
rollback;
