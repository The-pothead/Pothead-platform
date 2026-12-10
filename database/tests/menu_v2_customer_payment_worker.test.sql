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
 set local role service_role;
 if public.pothead_menu_v2_customer_payment_worker('read',cs,proof,h,null)->>'state'<>'reserved' then raise exception 'customer read mismatch';end if;
 begin perform public.pothead_menu_v2_customer_payment_worker('read',cs,repeat('b',64),h,null);raise exception 'wrong proof accepted';exception when raise_exception then if sqlerrm<>'PH_CHECKOUT_SESSION_REQUIRED' then raise;end if;end;
 begin perform public.pothead_menu_v2_customer_payment_worker('stage',cs,proof,h,jsonb_build_object('amounts',charge_snapshot,'origin','https://fixture.vercel.app'));raise exception 'other host accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_CUSTOMER_PAYMENT' then raise;end if;end;
 p:=public.pothead_menu_v2_customer_payment_worker('stage',cs,proof,h,jsonb_build_object('amounts',charge_snapshot,'origin',origin));
 if public.pothead_menu_v2_customer_payment_worker('begin',cs,proof,h,null)->>'phase'<>'creating' then raise exception 'begin mismatch';end if;
 r:=public.pothead_menu_v2_customer_settlement_worker('read',h,null);
 if r->>'state'<>'creating' or r?'quote' or r?'kitchen' then raise exception 'settlement projection leak';end if;
 perform public.pothead_menu_v2_customer_settlement_worker('attach',h,jsonb_build_object('session',sid));
 facts:=jsonb_build_object('id',sid,'livemode',false,'mode','payment','currency','usd','client_reference_id',h,'metadata',jsonb_build_object('reservation_id',h,'environment','pothead-v2-customer-test'),'amount_subtotal',1348,'amount_total',1348,'expires_at',p->'expires_epoch','total_details','{"amount_tax":0,"amount_discount":0,"amount_shipping":0}'::jsonb,'status','complete','payment_status','paid','payment_intent','pi_workerfixture');
 reset role;
 update pothead_private.menu_v2_customer_control set enabled=false,payment_enabled=false;
 perform pothead_private.menu_v2_customer_session_revoke(cs,proof);
 set local role service_role;
 if public.pothead_menu_v2_customer_settlement_worker('reconcile',h,facts)->>'decision'<>'confirm_once' or public.pothead_menu_v2_customer_settlement_worker('reconcile',h,facts)->>'decision'<>'already_confirmed' then raise exception 'worker terminal replay mismatch';end if;
 if public.pothead_menu_v2_customer_settlement_worker('read',h,null)->>'state'<>'paid' then raise exception 'paid worker read mismatch';end if;
 reset role;
end $$;
rollback;
