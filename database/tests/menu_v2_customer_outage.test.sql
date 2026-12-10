\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;cs uuid:=gen_random_uuid();h uuid:=gen_random_uuid();proof text:=repeat('a',64);req jsonb;q jsonb;k jsonb;dem jsonb;charge_snapshot jsonb;p jsonb;facts jsonb;sid text:='cs_test_workerfixture';r jsonb;job_id text;attempt_no integer;retry_due timestamptz;origin text:='https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app';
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
 perform pothead_private.menu_v2_customer_attach_payment(h,sid);
 update pothead_private.menu_v2_customer_control set recovery_enabled=true,enabled=false,payment_enabled=false;
 perform pothead_private.menu_v2_customer_session_revoke(cs,proof);
 set local role service_role;
 if public.pothead_menu_v2_customer_recovery_worker('schedule','{"limit":100}') is distinct from '1'::jsonb then raise exception 'missing webhook not scheduled';end if;
 if public.pothead_menu_v2_customer_recovery_worker('schedule','{"limit":100}') is distinct from '0'::jsonb then raise exception 'duplicate poll scheduled';end if;
 r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
 if r->>'kind' is distinct from 'poll' or r->>'reservationId' is distinct from h::text or r->>'sessionId' is distinct from sid or r->>'attempt' is distinct from '1' then raise exception 'scheduled poll mismatch';end if;
 job_id:=r->>'id';
 if public.pothead_menu_v2_customer_recovery_worker('finish',jsonb_build_object('job',job_id,'lease',r->>'lease','facts',facts))->>'code' is distinct from 'confirm_once' then raise exception 'missing webhook payment not recovered';end if;
 if public.pothead_menu_v2_customer_recovery_worker('schedule','{"limit":100}') is distinct from '0'::jsonb then raise exception 'terminal payment scheduled';end if;
 reset role;
 if (select count(*) from pothead_private.menu_v2_customer_payment_jobs where reservation_id=h)<>1 or not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h and state='consumed') or (select count(*) from pothead_private.menu_v2_customer_test_paid where reservation_id=h)<>1 then raise exception 'missing webhook settlement invariant failed';end if;
 raise notice 'PAY-08 PASS: missing webhook recovered by scheduled poll with checkout disabled';
end $$;
rollback;

\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;cs uuid:=gen_random_uuid();h uuid:=gen_random_uuid();proof text:=repeat('a',64);req jsonb;q jsonb;k jsonb;dem jsonb;charge_snapshot jsonb;p jsonb;facts jsonb;sid text:='cs_test_workerfixture';r jsonb;job_id text;attempt_no integer;retry_due timestamptz;origin text:='https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app';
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
 perform pothead_private.menu_v2_customer_attach_payment(h,sid);
 update pothead_private.menu_v2_customer_control set recovery_enabled=true,enabled=false,payment_enabled=false;
 perform pothead_private.menu_v2_customer_session_revoke(cs,proof);
 set local role service_role;
 if public.pothead_menu_v2_customer_recovery_worker('schedule','{"limit":100}') is distinct from '1'::jsonb then raise exception 'missing webhook not scheduled';end if;
 if public.pothead_menu_v2_customer_recovery_worker('schedule','{"limit":100}') is distinct from '0'::jsonb then raise exception 'duplicate poll scheduled';end if;
 r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
 if r->>'kind' is distinct from 'poll' or r->>'reservationId' is distinct from h::text or r->>'sessionId' is distinct from sid or r->>'attempt' is distinct from '1' then raise exception 'scheduled poll mismatch';end if;
 job_id:=r->>'id';
 for attempt_no in 1..8 loop
  if r->>'id' is distinct from job_id or r->>'attempt' is distinct from attempt_no::text then raise exception 'retry attempt mismatch';end if;
  if public.pothead_menu_v2_customer_recovery_worker('fail',jsonb_build_object('job',job_id,'lease',r->>'lease')) is distinct from to_jsonb(case when attempt_no=8 then 'review' else 'queued' end) then raise exception 'retry state mismatch';end if;
  r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
  if r is not null and r<>'null'::jsonb then raise exception 'retry backoff or ceiling bypassed';end if;
  reset role;
  if not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h and state='held') or exists(select 1 from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=h) or exists(select 1 from pothead_private.menu_v2_customer_test_paid where reservation_id=h) then raise exception 'provider failure altered allocation or payment';end if;
  if attempt_no<8 then
   select due_at into strict retry_due from pothead_private.menu_v2_customer_payment_jobs where id=job_id and state='queued' and attempts=attempt_no and result_code='retryable_failure';
   if retry_due<=clock_timestamp() or retry_due>clock_timestamp()+make_interval(secs=>least(900,15*(1<<attempt_no))) then raise exception 'backoff outside bound';end if;
   update pothead_private.menu_v2_customer_payment_jobs set due_at=clock_timestamp()-interval '1 second' where id=job_id;
   set local role service_role;
   r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
  end if;
 end loop;
 if not exists(select 1 from pothead_private.menu_v2_customer_payment_jobs where id=job_id and attempts=8 and state='review' and result_code='retry_exhausted' and lease_token is null and lease_until is null) then raise exception 'exhaustion did not escalate';end if;
 set local role service_role;
 if public.pothead_menu_v2_customer_recovery_worker('schedule','{"limit":100}') is distinct from '0'::jsonb then raise exception 'review bypassed by new poll';end if;
 r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
 if r is not null and r<>'null'::jsonb then raise exception 'review reclaimed';end if;
 reset role;
 raise notice 'PAY-08 PASS: eight provider failures escalate to review without releasing stock or recording payment';
end $$;
rollback;
