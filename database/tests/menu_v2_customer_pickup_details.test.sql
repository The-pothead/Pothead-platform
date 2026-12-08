\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;cs uuid:=gen_random_uuid();h uuid:=gen_random_uuid();proof text:=repeat('a',64);req jsonb;q jsonb;k jsonb;dem jsonb;charge_snapshot jsonb;p jsonb;facts jsonb;sid text:='cs_test_workerfixture';r jsonb;role_name text;origin text:='https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app';
begin
 foreach role_name in array array['anon','authenticated'] loop
  if has_function_privilege(role_name,'public.pothead_menu_v2_customer_payment_worker(text,uuid,text,uuid,jsonb)','EXECUTE') or has_function_privilege(role_name,'public.pothead_menu_v2_customer_settlement_worker(text,uuid,jsonb)','EXECUTE') then raise exception 'browser payment worker grant leak';end if;
 end loop;
 if not has_function_privilege('service_role','public.pothead_menu_v2_customer_payment_worker(text,uuid,text,uuid,jsonb)','EXECUTE') or not has_function_privilege('service_role','public.pothead_menu_v2_customer_settlement_worker(text,uuid,jsonb)','EXECUTE') or has_function_privilege('service_role','pothead_private.menu_v2_customer_payment_read(uuid)','EXECUTE') then raise exception 'worker grant scope mismatch';end if;
 update pothead_private.preview_gate set enabled=true;
 update pothead_private.menu_v2_customer_control set enabled=true,payment_enabled=true;
 update pothead_private.drops set sales_open_at=clock_timestamp()-interval '1 hour' where id=d;
 perform pothead_private.menu_v2_customer_publish(d,1);
 select id into strict s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 perform pothead_private.menu_v2_customer_session_issue(cs,proof,floor(extract(epoch from clock_timestamp()))::bigint);
 req:=jsonb_build_object('dropId',d,'version',d::text||':1','potatoes','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb,'extras','{}'::jsonb);
 q:='{"jumboPotatoes":1,"subtotalCents":1348,"containers":1,"dessertServings":0,"lines":[{"recipeKey":"build_your_own"}],"demand":{"butter":8,"mac_and_cheese":88},"beverages":{"bottled_water":1},"sideServings":{"side_mac_and_cheese":1,"side_chips":1}}';
 k:=jsonb_build_object('version',d::text||':1','previewOnly',true,'jumboPotatoes',1,'subtotalCents',1348,'separateContainers',1,'tickets','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb);
 dem:='{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||s::text,1);
 charge_snapshot:=jsonb_build_object('currency','usd','version',d::text||':1','policy','{"id":"fixture_only","revision":1,"mode":"fictional_no_tax","rateBasisPoints":0,"rounding":"order_half_up"}'::jsonb,'lines','[{"id":"fixture","kind":"potato","key":"build_your_own","label":"Fixture charge","cents":1348,"taxable":false}]'::jsonb,'taxableCents',0,'subtotalCents',1348,'taxCents',0,'totalCents',1348);
 perform pothead_private.menu_v2_customer_reserve(cs,proof,h,d,1,s,req,q,k,dem);
 if has_function_privilege('anon','public.pothead_menu_v2_customer_pickup_worker(text,uuid,text,uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_menu_v2_customer_pickup_worker(text,uuid,text,uuid,jsonb)','EXECUTE') or has_table_privilege('service_role','pothead_private.menu_v2_customer_pickup_details','SELECT') then raise exception 'pickup details grant leak';end if;
 set local role service_role;
 begin perform public.pothead_menu_v2_customer_payment_worker('stage',cs,proof,h,jsonb_build_object('amounts',charge_snapshot,'origin',origin));raise exception 'payment staged without pickup details';exception when raise_exception then if sqlerrm<>'PH_PICKUP_DETAILS_REQUIRED' then raise;end if;end;
 if public.pothead_menu_v2_customer_pickup_worker('read',cs,proof,h,null) is not null then raise exception 'unexpected details';end if;
 begin perform public.pothead_menu_v2_customer_pickup_worker('read',cs,repeat('b',64),h,null);raise exception 'wrong proof read accepted';exception when raise_exception then if sqlerrm<>'PH_CHECKOUT_SESSION_REQUIRED' then raise;end if;end;
 r:='{"name":"Test Customer","phone":"+12025550123","color":"White","make":"Ford","model":"F-150"}';
 begin perform public.pothead_menu_v2_customer_pickup_worker('save',cs,proof,h,r||'{"phone":"bad"}');raise exception 'invalid phone accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_PICKUP_DETAILS' then raise;end if;end;
 if public.pothead_menu_v2_customer_pickup_worker('save',cs,proof,h,r) is distinct from r or public.pothead_menu_v2_customer_pickup_worker('read',cs,proof,h,null) is distinct from r then raise exception 'saved details mismatch';end if;
 r:=r||'{"color":"Blue"}';
 if public.pothead_menu_v2_customer_pickup_worker('save',cs,proof,h,r) is distinct from r then raise exception 'pre-payment edit failed';end if;
 p:=public.pothead_menu_v2_customer_payment_worker('stage',cs,proof,h,jsonb_build_object('amounts',charge_snapshot,'origin',origin));
 if public.pothead_menu_v2_customer_pickup_worker('save',cs,proof,h,r) is distinct from r then raise exception 'exact retry failed';end if;
 begin perform public.pothead_menu_v2_customer_pickup_worker('save',cs,proof,h,r||'{"color":"Red"}');raise exception 'staged details changed';exception when raise_exception then if sqlerrm<>'PH_PICKUP_DETAILS_LOCKED' then raise;end if;end;
 if public.pothead_menu_v2_customer_payment_worker('begin',cs,proof,h,null)->>'phase'<>'creating' then raise exception 'begin failed';end if;
 reset role;
 if not exists(select 1 from pothead_private.menu_v2_customer_pickup_details where reservation_id=h and vehicle_color='Blue') then raise exception 'pickup data missing';end if;
end $$;
rollback;
