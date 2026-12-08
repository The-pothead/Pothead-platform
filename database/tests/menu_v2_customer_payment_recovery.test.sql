\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;cs uuid:=gen_random_uuid();h uuid:=gen_random_uuid();proof text:=repeat('a',64);req jsonb;q jsonb;k jsonb;dem jsonb;charge_snapshot jsonb;p jsonb;facts jsonb;sid text:='cs_test_workerfixture';r jsonb;role_name text;origin text:='https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app';
begin
 if has_function_privilege('anon','public.pothead_menu_v2_customer_recovery_worker(text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_menu_v2_customer_recovery_worker(text,jsonb)','EXECUTE') or not has_function_privilege('service_role','public.pothead_menu_v2_customer_recovery_worker(text,jsonb)','EXECUTE') then raise exception 'recovery worker grant mismatch';end if;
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
 p:=pothead_private.menu_v2_customer_stage_payment(cs,proof,h,charge_snapshot,origin);
 perform pothead_private.menu_v2_customer_begin_payment(cs,proof,h);
 facts:=jsonb_build_object('id',sid,'livemode',false,'mode','payment','currency','usd','client_reference_id',h,'metadata',jsonb_build_object('reservation_id',h,'environment','pothead-v2-customer-test'),'amount_subtotal',1348,'amount_total',1348,'expires_at',p->'expires_epoch','total_details','{"amount_tax":0,"amount_discount":0,"amount_shipping":0}'::jsonb,'status','complete','payment_status','paid','payment_intent','pi_recoveryfixture');
 begin perform public.pothead_menu_v2_customer_recovery_worker('claim','{}');raise exception 'disabled recovery allowed';exception when raise_exception then if sqlerrm<>'PH_V2_CUSTOMER_RECOVERY_DISABLED' then raise;end if;end;
 update pothead_private.menu_v2_customer_control set recovery_enabled=true,enabled=false,payment_enabled=false;
 perform pothead_private.menu_v2_customer_session_revoke(cs,proof);
 set local role service_role;
 if public.pothead_menu_v2_customer_recovery_worker('enqueue',jsonb_build_object('event','evt_recoveryfixture','reservation',h,'session',sid))<>'"queued"'::jsonb then raise exception 'enqueue failed';end if;
 if public.pothead_menu_v2_customer_recovery_worker('enqueue',jsonb_build_object('event','evt_recoveryfixture','reservation',h,'session',sid))<>'"queued"'::jsonb then raise exception 'replay failed';end if;
 begin perform public.pothead_menu_v2_customer_recovery_worker('enqueue',jsonb_build_object('event','evt_recoveryfixture','reservation',h,'session','cs_test_conflict'));raise exception 'conflicting event accepted';exception when raise_exception then if sqlerrm<>'PH_EVENT_CONFLICT' then raise;end if;end;
 r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
 if r->>'id'<>'evt_recoveryfixture' then raise exception 'claim mismatch';end if;
 begin perform public.pothead_menu_v2_customer_recovery_worker('finish',jsonb_build_object('job',r->>'id','lease',gen_random_uuid(),'facts',facts));raise exception 'wrong lease accepted';exception when raise_exception then if sqlerrm<>'PH_JOB_LEASE_LOST' then raise;end if;end;
 if public.pothead_menu_v2_customer_recovery_worker('finish',jsonb_build_object('job',r->>'id','lease',r->>'lease','facts',facts))->>'code'<>'confirm_once' then raise exception 'settlement failed';end if;
 reset role;
 if not exists(select 1 from pothead_private.menu_v2_customer_payment_jobs where id='evt_recoveryfixture' and state='done') or not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h and state='consumed') then raise exception 'atomic finish failed';end if;
 if pothead_private.menu_v2_customer_schedule(100)<>0 then raise exception 'terminal allocation scheduled';end if;
end $$;
rollback;
