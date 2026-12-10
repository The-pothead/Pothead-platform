\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;cs uuid:=gen_random_uuid();h uuid:=gen_random_uuid();proof text:=repeat('a',64);req jsonb;q jsonb;k jsonb;dem jsonb;charge_snapshot jsonb;p jsonb;facts jsonb;sid text:='cs_test_workerfixture';r jsonb;stale_lease uuid;retry_due timestamptz;role_name text;origin text:='https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app';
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
 -- Provider retrieval outage: a failed attempt must preserve the allocation and queue a bounded retry.
 if public.pothead_menu_v2_customer_recovery_worker('fail',jsonb_build_object('job',r->>'id','lease',r->>'lease')) is distinct from '"queued"'::jsonb then raise exception 'retry was not queued';end if;
 r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
 if r is not null and r<>'null'::jsonb then raise exception 'retry backoff bypassed';end if;
 reset role;
 select due_at into strict retry_due from pothead_private.menu_v2_customer_payment_jobs where id='evt_recoveryfixture' and state='queued' and attempts=1 and result_code='retryable_failure';
 if retry_due<=clock_timestamp() or retry_due>clock_timestamp()+interval '30 seconds' then raise exception 'retry deadline mismatch';end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h and state='held') or exists(select 1 from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=h) or exists(select 1 from pothead_private.menu_v2_customer_test_paid where reservation_id=h) then raise exception 'failed retrieval changed settlement';end if;
 -- Accelerate only this disposable fixture's clock-dependent fields.
 update pothead_private.menu_v2_customer_payment_jobs set due_at=clock_timestamp()-interval '1 second' where id='evt_recoveryfixture';
 set local role service_role;
 r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
 if r->>'id' is distinct from 'evt_recoveryfixture' or r->>'attempt' is distinct from '2' then raise exception 'retry not reclaimed';end if;
 stale_lease:=(r->>'lease')::uuid;
 reset role;
 -- Simulate a crashed worker whose lease elapsed before it could acknowledge verified payment.
 update pothead_private.menu_v2_customer_payment_jobs set lease_until=clock_timestamp()-interval '1 second' where id='evt_recoveryfixture';
 set local role service_role;
 r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
 if r->>'id' is distinct from 'evt_recoveryfixture' or r->>'attempt' is distinct from '3' or (r->>'lease')::uuid is not distinct from stale_lease then raise exception 'crashed worker not fenced';end if;
 begin perform public.pothead_menu_v2_customer_recovery_worker('finish',jsonb_build_object('job',r->>'id','lease',stale_lease,'facts',facts));raise exception 'stale finish accepted';exception when raise_exception then if sqlerrm<>'PH_JOB_LEASE_LOST' then raise;end if;end;
 begin perform public.pothead_menu_v2_customer_recovery_worker('fail',jsonb_build_object('job',r->>'id','lease',stale_lease));raise exception 'stale failure accepted';exception when raise_exception then if sqlerrm<>'PH_JOB_LEASE_LOST' then raise;end if;end;
 if public.pothead_menu_v2_customer_recovery_worker('finish',jsonb_build_object('job',r->>'id','lease',r->>'lease','facts',facts))->>'code' is distinct from 'confirm_once' then raise exception 'settlement failed';end if;
 -- Simulate a provider retry after a lost acknowledgement and a second event for the same settlement.
 if public.pothead_menu_v2_customer_recovery_worker('enqueue',jsonb_build_object('event','evt_recoveryfixture','reservation',h,'session',sid)) is distinct from '"done"'::jsonb then raise exception 'completed event replay reopened work';end if;
 if public.pothead_menu_v2_customer_recovery_worker('enqueue',jsonb_build_object('event','evt_recoveryfixtureduplicate','reservation',h,'session',sid)) is distinct from '"queued"'::jsonb then raise exception 'second event enqueue failed';end if;
 r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
 if r->>'id' is distinct from 'evt_recoveryfixtureduplicate' then raise exception 'second event claim failed';end if;
 if public.pothead_menu_v2_customer_recovery_worker('finish',jsonb_build_object('job',r->>'id','lease',r->>'lease','facts',facts))->>'code' is distinct from 'already_confirmed' then raise exception 'duplicate settlement not idempotent';end if;
 reset role;
 if (select count(*) from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=h and outcome='paid')<>1 or (select count(*) from pothead_private.menu_v2_customer_test_paid where reservation_id=h)<>1 then raise exception 'settlement duplicated';end if;
 raise notice 'PAY-08 PASS: provider failure backoff, crashed lease fencing, acknowledgement replay and duplicate settlement';
 if not exists(select 1 from pothead_private.menu_v2_customer_payment_jobs where id='evt_recoveryfixture' and state='done') or not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h and state='consumed') then raise exception 'atomic finish failed';end if;
 if pothead_private.menu_v2_customer_schedule(100)<>0 then raise exception 'terminal allocation scheduled';end if;
end $$;
rollback;
