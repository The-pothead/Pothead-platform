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

do $$ declare d uuid:='52000000-0000-4000-8000-000000000001'; r jsonb;s uuid;sid uuid:=gen_random_uuid();begin
 if has_function_privilege('anon','public.pothead_preview_menu_v2_customer_discover()','EXECUTE') or has_function_privilege('authenticated','public.pothead_preview_menu_v2_customer_discover()','EXECUTE') or not has_function_privilege('service_role','public.pothead_preview_menu_v2_customer_discover()','EXECUTE') then raise exception 'discovery grant leak';end if;
 if public.pothead_preview_menu_v2_customer_discover()->'drops'<>'[]'::jsonb then raise exception 'disabled discovery';end if;
 update pothead_private.menu_v2_customer_control set enabled=true;
 if public.pothead_preview_menu_v2_customer_discover()->'drops'<>'[]'::jsonb then raise exception 'draft visible';end if;
 perform pothead_private.menu_v2_customer_publish(d,1);
 if public.pothead_preview_menu_v2_customer_discover()->'drops'<>'[]'::jsonb then raise exception 'future drop visible';end if;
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

update pothead_private.menu_v2_customer_control set enabled=true;
update pothead_private.drops set sales_open_at=clock_timestamp()-interval '1 hour' where id='52000000-0000-4000-8000-000000000001';
select pothead_private.menu_v2_customer_publish('52000000-0000-4000-8000-000000000001',1);
set local role service_role;
do $$ declare r jsonb;begin
 r:=public.pothead_preview_menu_v2_customer_discover();
 if jsonb_array_length(r->'drops')<>1 or r->'drops'->0->>'state'<>'open' or r->'drops'->0->'experiments'->0->>'number'<>'1' or r->'drops'->0->'experiments'->0->>'priceCents'<>'1499' or r::text like '%supplier%' or r::text like '%budget%' or r::text like '%inventorySku%' or r::text like '%saved_by%' then raise exception 'discovery projection mismatch: %',r;end if;
end $$;
reset role;
do $$ declare d uuid:='52000000-0000-4000-8000-000000000001';sid uuid:=gen_random_uuid();s uuid;r jsonb;begin
 select id into s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 perform pothead_private.menu_v2_customer_session_issue(sid,repeat('a',64),floor(extract(epoch from clock_timestamp()))::bigint);
 insert into pothead_private.menu_v2_customer_allocations(id,session_id,drop_id,revision,slot_id,demand,state) values(gen_random_uuid(),sid,d,1,s,jsonb_build_object('potato',1,'recipe:lab_discovery',1,'slot:'||s::text,1),'held');
 r:=public.pothead_preview_menu_v2_customer_discover();
 if r->'drops'->0->'experiments'->0->>'soldOut'<>'true' or r->'drops'->0->>'state'<>'open' then raise exception 'experiment stock mismatch';end if;
 update pothead_private.menu_v2_customer_allocations set demand=jsonb_build_object('potato',4,'recipe:lab_discovery',1,'recipe:build_your_own',3,'slot:'||s::text,4) where session_id=sid;
 if public.pothead_preview_menu_v2_customer_discover()->'drops'->0->>'state'<>'sold_out' then raise exception 'sold out mismatch';end if;
 update pothead_private.preview_gate set enabled=false;
 if public.pothead_preview_menu_v2_customer_discover()->'drops'<>'[]'::jsonb then raise exception 'preview gate leak';end if;
 update pothead_private.preview_gate set enabled=true;
 perform pothead_private.menu_v2_customer_close(d);
 if public.pothead_preview_menu_v2_customer_discover()->'drops'<>'[]'::jsonb then raise exception 'closed drop leak';end if;
end $$;
rollback;
