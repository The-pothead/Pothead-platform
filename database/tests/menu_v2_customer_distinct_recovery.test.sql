\set ON_ERROR_STOP on
begin;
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
select pothead_private.menu_v2_stage_stock('52000000-0000-4000-8000-000000000001',1,'{"potato":4,"container":4,"ingredient:butter":64,"ingredient:mac_and_cheese":704,"side:side_chips":4,"drink:bottled_water":4}');

do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;cs uuid:=gen_random_uuid();h uuid:=gen_random_uuid();proof text:=repeat('a',64);req jsonb;q jsonb;k jsonb;dem jsonb;charge_snapshot jsonb;p jsonb;facts jsonb;sid text:='cs_test_workerfixture';r jsonb;i integer;ids uuid[]:=array[]::uuid[];sessions text[]:=array[]::text[];evidence jsonb:='{}';seen uuid[]:=array[]::uuid[];r2 jsonb;origin text:='https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app';
begin
 if has_function_privilege('anon','public.pothead_menu_v2_customer_recovery_worker(text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_menu_v2_customer_recovery_worker(text,jsonb)','EXECUTE') or not has_function_privilege('service_role','public.pothead_menu_v2_customer_recovery_worker(text,jsonb)','EXECUTE') then raise exception 'recovery worker grant mismatch';end if;
 update pothead_private.preview_gate set enabled=true;
 update pothead_private.menu_v2_customer_control set enabled=true,payment_enabled=true;
 update pothead_private.drops set sales_open_at=clock_timestamp()-interval '1 hour' where id=d;
 perform pothead_private.menu_v2_customer_publish(d,1);
 select id into strict s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 for i in 1..4 loop
 cs:=gen_random_uuid();h:=gen_random_uuid();sid:='cs_test_distinct'||i;
 perform pothead_private.menu_v2_customer_session_issue(cs,proof,floor(extract(epoch from clock_timestamp()))::bigint);
 req:=jsonb_build_object('dropId',d,'version',d::text||':1','potatoes','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb,'extras','{}'::jsonb);
 q:='{"jumboPotatoes":1,"subtotalCents":1348,"containers":1,"dessertServings":0,"lines":[{"recipeKey":"build_your_own"}],"demand":{"butter":8,"mac_and_cheese":88},"beverages":{"bottled_water":1},"sideServings":{"side_mac_and_cheese":1,"side_chips":1}}';
 k:=jsonb_build_object('version',d::text||':1','previewOnly',true,'jumboPotatoes',1,'subtotalCents',1348,'separateContainers',1,'tickets','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb);
 dem:='{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||s::text,1);
 charge_snapshot:=jsonb_build_object('currency','usd','version',d::text||':1','policy','{"id":"fixture_only","revision":1,"mode":"fictional_no_tax","rateBasisPoints":0,"rounding":"order_half_up"}'::jsonb,'lines','[{"id":"fixture","kind":"potato","key":"build_your_own","label":"Fixture charge","cents":1348,"taxable":false}]'::jsonb,'taxableCents',0,'subtotalCents',1348,'taxCents',0,'totalCents',1348);
 perform pothead_private.menu_v2_customer_reserve(cs,proof,h,d,1,s,req,q,k,dem);
 p:=pothead_private.menu_v2_customer_stage_payment(cs,proof,h,charge_snapshot,origin);
 perform pothead_private.menu_v2_customer_begin_payment(cs,proof,h);
 facts:=jsonb_build_object('id',sid,'livemode',false,'mode','payment','currency','usd','client_reference_id',h,'metadata',jsonb_build_object('reservation_id',h,'environment','pothead-v2-customer-test'),'amount_subtotal',1348,'amount_total',1348,'expires_at',p->'expires_epoch','total_details','{"amount_tax":0,"amount_discount":0,"amount_shipping":0}'::jsonb,'status','complete','payment_status','paid','payment_intent','pi_distinct'||i);
 perform pothead_private.menu_v2_customer_attach_payment(h,sid);
 ids:=array_append(ids,h);sessions:=array_append(sessions,sid);evidence:=evidence||jsonb_build_object(h::text,facts);
 perform pothead_private.menu_v2_customer_session_revoke(cs,proof);
 end loop;
 update pothead_private.menu_v2_customer_control set recovery_enabled=true,enabled=false,payment_enabled=false;

 if (select count(*) from pothead_private.menu_v2_customer_allocations where id=any(ids) and state='held')<>4 then raise exception 'four distinct holds not created';end if;
 set local role service_role;
 for i in 1..4 loop
  if public.pothead_menu_v2_customer_recovery_worker('enqueue',jsonb_build_object('event','evt_distinct_'||i,'reservation',ids[i],'session',sessions[i])) is distinct from '"queued"'::jsonb then raise exception 'distinct enqueue failed';end if;
 end loop;
 if public.pothead_menu_v2_customer_recovery_worker('schedule','{"limit":100}') is distinct from '0'::jsonb then raise exception 'duplicate scheduled jobs';end if;
 for i in 1..4 loop
  r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
  h:=(r->>'reservationId')::uuid;
  if h is null or not h=any(ids) or h=any(seen) then raise exception 'distinct claim missing or repeated';end if;
  if r->>'sessionId' is distinct from evidence->h::text->>'id' then raise exception 'cross-reservation session';end if;
  r2:=public.pothead_menu_v2_customer_recovery_worker('finish',jsonb_build_object('job',r->>'id','lease',r->>'lease','facts',evidence->h::text));
  if r2->>'code' is distinct from 'confirm_once' then raise exception 'distinct settlement failed';end if;
  seen:=array_append(seen,h);
 end loop;
 r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
 if r is not null and r<>'null'::jsonb then raise exception 'unexpected remaining claim';end if;
 reset role;
 if (select count(*) from pothead_private.menu_v2_customer_payment_jobs where reservation_id=any(ids) and state='done')<>4 or (select count(*) from pothead_private.menu_v2_customer_test_paid where reservation_id=any(ids))<>4 or (select count(*) from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=any(ids))<>4 or (select count(*) from pothead_private.menu_v2_customer_allocations where id=any(ids) and state='consumed')<>4 then raise exception 'distinct settlement invariants failed';end if;
 raise notice 'PAY-08 PASS: four independent attached reservations reconcile with separate evidence and exactly one paid record each';
end $$;
rollback;
