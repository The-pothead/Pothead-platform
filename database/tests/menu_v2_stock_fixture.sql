-- Disposable CI fixture. Caller must open transaction.
update pothead_private.preview_gate set enabled=true;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';a text:=to_char((now() at time zone 'America/Chicago')+interval '1 day','YYYY-MM-DD"T"HH24:MI');b text:=to_char((now() at time zone 'America/Chicago')+interval '2 days','YYYY-MM-DD"T"HH24:MI');s text:=to_char((now() at time zone 'America/Chicago')+interval '3 days','YYYY-MM-DD"T"HH24:MI');e text:=to_char((now() at time zone 'America/Chicago')+interval '3 days 100 minutes','YYYY-MM-DD"T"HH24:MI');r jsonb;v jsonb;
begin
 perform public.pothead_preview_create_drop(d,'40000000-0000-4000-8000-000000000004','V2 stock CI',25,20,5,a,b,s,e);
 r:=public.pothead_preview_menu_v2_drop(d);
 select jsonb_object_agg(key,value->'revision') into v from jsonb_each(r->'catalog');
 perform public.pothead_preview_save_menu_v2_drop(gen_random_uuid(),d,0,v,'{"recipes":{"build_your_own":4},"toppings":["butter","mac_and_cheese"],"sides":["side_mac_and_cheese","side_chips"],"drinks":["bottled_water"],"omissions":{},"dessertRevision":null}');
end $$;
reset role;
-- One 3 oz prepared mac portion + one 8 oz side; exactly one order can use both.
select pothead_private.menu_v2_stage_stock('52000000-0000-4000-8000-000000000001',1,'{"potato":4,"container":4,"ingredient:butter":64,"ingredient:mac_and_cheese":176,"side:side_chips":4,"drink:bottled_water":4}');
