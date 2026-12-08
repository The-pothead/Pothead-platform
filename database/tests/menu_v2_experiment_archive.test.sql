\set ON_ERROR_STOP on
begin;
-- Disposable CI fixture. Caller must open transaction.
update pothead_private.preview_gate set enabled=true;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';a text:=to_char((now() at time zone 'America/Chicago')+interval '1 day','YYYY-MM-DD"T"HH24:MI');b text:=to_char((now() at time zone 'America/Chicago')+interval '2 days','YYYY-MM-DD"T"HH24:MI');s text:=to_char((now() at time zone 'America/Chicago')+interval '3 days','YYYY-MM-DD"T"HH24:MI');e text:=to_char((now() at time zone 'America/Chicago')+interval '3 days 100 minutes','YYYY-MM-DD"T"HH24:MI');r jsonb;v jsonb;
begin
 perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','lab_discovery',0,'{"label":"Fictional experiment","priceCents":1499,"enabled":true,"allergens":"","description":"CI only","slots":{"butter":8},"experimentNumber":1}');
 perform public.pothead_preview_create_drop(d,'40000000-0000-4000-8000-000000000004','V2 stock CI',25,20,5,a,b,s,e);
 r:=public.pothead_preview_menu_v2_drop(d);
 select jsonb_object_agg(key,value->'revision') into v from jsonb_each(r->'catalog');
 perform public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),d,0,v,'{"recipes":{"build_your_own":4,"lab_discovery":1},"toppings":["butter","mac_and_cheese"],"sides":["side_mac_and_cheese","side_chips"],"drinks":["bottled_water"],"omissions":{},"dessertRevision":null}');
end $$;
reset role;
-- One 3 oz prepared mac portion + one 8 oz side; exactly one order can use both.
select pothead_private.menu_v2_stage_stock('52000000-0000-4000-8000-000000000001',1,'{"potato":4,"container":4,"ingredient:butter":64,"ingredient:mac_and_cheese":176,"side:side_chips":4,"drink:bottled_water":4}');

do $$ declare d uuid:='52000000-0000-4000-8000-000000000001';r jsonb;begin
 if has_function_privilege('anon','public.pothead_preview_menu_v2_experiment_archive()','EXECUTE') or has_function_privilege('authenticated','public.pothead_preview_menu_v2_experiment_archive()','EXECUTE') or not has_function_privilege('service_role','public.pothead_preview_menu_v2_experiment_archive()','EXECUTE') then raise exception 'archive grant leak';end if;
 if public.pothead_preview_menu_v2_experiment_archive()->'experiments'<>'[]'::jsonb then raise exception 'draft leaked';end if;
 update pothead_private.menu_v2_customer_control set enabled=true;
 perform pothead_private.menu_v2_customer_publish(d,1);
 if public.pothead_preview_menu_v2_experiment_archive()->'experiments'<>'[]'::jsonb then raise exception 'future release leaked';end if;
 perform pothead_private.menu_v2_customer_close(d);
 if public.pothead_preview_menu_v2_experiment_archive()->'experiments'<>'[]'::jsonb then raise exception 'future cancelled release leaked';end if;
end $$;
rollback;
begin;
-- Disposable CI fixture. Caller must open transaction.
update pothead_private.preview_gate set enabled=true;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';a text:=to_char((now() at time zone 'America/Chicago')+interval '1 day','YYYY-MM-DD"T"HH24:MI');b text:=to_char((now() at time zone 'America/Chicago')+interval '2 days','YYYY-MM-DD"T"HH24:MI');s text:=to_char((now() at time zone 'America/Chicago')+interval '3 days','YYYY-MM-DD"T"HH24:MI');e text:=to_char((now() at time zone 'America/Chicago')+interval '3 days 100 minutes','YYYY-MM-DD"T"HH24:MI');r jsonb;v jsonb;
begin
 perform public.pothead_preview_save_menu_v2(gen_random_uuid(),'recipe','lab_discovery',0,'{"label":"Fictional experiment","priceCents":1499,"enabled":true,"allergens":"","description":"CI only","slots":{"butter":8},"experimentNumber":1}');
 perform public.pothead_preview_create_drop(d,'40000000-0000-4000-8000-000000000004','V2 stock CI',25,20,5,a,b,s,e);
 r:=public.pothead_preview_menu_v2_drop(d);
 select jsonb_object_agg(key,value->'revision') into v from jsonb_each(r->'catalog');
 perform public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),d,0,v,'{"recipes":{"build_your_own":4,"lab_discovery":1},"toppings":["butter","mac_and_cheese"],"sides":["side_mac_and_cheese","side_chips"],"drinks":["bottled_water"],"omissions":{},"dessertRevision":null}');
end $$;
reset role;
-- One 3 oz prepared mac portion + one 8 oz side; exactly one order can use both.
select pothead_private.menu_v2_stage_stock('52000000-0000-4000-8000-000000000001',1,'{"potato":4,"container":4,"ingredient:butter":64,"ingredient:mac_and_cheese":176,"side:side_chips":4,"drink:bottled_water":4}');

-- Historical publication fixture. Do not mutate a frozen publication: move the draft before inserting the historical row.
update pothead_private.drops set sales_open_at=now()-interval '4 days',sales_close_at=now()-interval '3 days',pickup_start_at=now()-interval '2 days',pickup_end_at=now()-interval '2 days'+interval '100 minutes' where id='52000000-0000-4000-8000-000000000001';
insert into pothead_private.menu_v2_customer_publications(drop_id,revision,published_at,closed_at) values('52000000-0000-4000-8000-000000000001',1,now()-interval '5 days',now()-interval '3 days');
set local role service_role;
do $$ declare r jsonb;begin
 r:=public.pothead_preview_menu_v2_experiment_archive();
 if jsonb_array_length(r->'experiments')<>1 or r->'experiments'->0->>'number'<>'1' or r->'experiments'->0->>'label'<>'Fictional experiment' or r->'experiments'->0->>'description'<>'CI only' or r->'experiments'->0->>'releaseLabel'<>'DEMO — V2 stock CI' or (select count(*) from jsonb_object_keys(r->'experiments'->0))<>5 then raise exception 'archive projection mismatch: %',r;end if;
end $$;
reset role;
update pothead_private.preview_gate set enabled=false;
do $$ begin
 if public.pothead_preview_menu_v2_experiment_archive()->'experiments'<>'[]'::jsonb then raise exception 'preview gate leak';end if;
 if exists(select 1 from pothead_private.menu_v2_customer_control where enabled or payment_enabled or recovery_enabled or refund_enabled) then raise exception 'commerce gates changed';end if;
end $$;
rollback;
