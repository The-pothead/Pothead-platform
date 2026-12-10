\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;cs uuid:=gen_random_uuid();h uuid:=gen_random_uuid();proof text:=repeat('a',64);req jsonb;q jsonb;k jsonb;dem jsonb;charge_snapshot jsonb;p jsonb;facts jsonb;sid text:='cs_test_workerfixture';r jsonb;job_id text;first_job text;stale_lease uuid;r2 jsonb;i integer;confirmed integer:=0;replayed integer:=0;origin text:='https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app';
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
 -- Fifty synthetic event deliveries for one existing checkout, not fifty orders or a throughput benchmark.
 set local role service_role;
 for i in 1..50 loop
  if public.pothead_menu_v2_customer_recovery_worker('enqueue',jsonb_build_object('event','evt_backlog_'||lpad(i::text,2,'0'),'reservation',h,'session',sid)) is distinct from '"queued"'::jsonb then raise exception 'backlog enqueue failed';end if;
 end loop;
 r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
 first_job:=r->>'id';stale_lease:=(r->>'lease')::uuid;
 if first_job is null or stale_lease is null then raise exception 'first lease missing';end if;
 reset role;
 -- Model a scheduler outage by aging disposable due times and expiring the interrupted lease.
 update pothead_private.menu_v2_customer_payment_jobs set due_at=statement_timestamp()-interval '15 minutes' where reservation_id=h;
 update pothead_private.menu_v2_customer_payment_jobs set lease_until=statement_timestamp()-interval '14 minutes' where id=first_job;
 if (select count(*) from pothead_private.menu_v2_customer_payment_jobs where reservation_id=h and state in ('queued','running'))<>50 then raise exception 'outage lost queue records';end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h and state='held') or exists(select 1 from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=h) then raise exception 'outage changed payment or stock';end if;
 -- Verify the owner projection detects the aged backlog before recovery.
 set local role authenticated;
 perform set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
 r:=public.pothead_preview_menu_v2_customer_recovery_health();
 if (r->>'queued')::int is distinct from 49 or (r->>'due')::int is distinct from 49 or (r->>'running')::int is distinct from 1 or (r->>'expiredLeases')::int is distinct from 1 or (r->>'oldestDueSeconds')::int<900 then raise exception 'aged backlog health mismatch: queued %, due %, running %, expired %, age %',r->>'queued',r->>'due',r->>'running',r->>'expiredLeases',r->>'oldestDueSeconds';end if;
 reset role;
 set local role service_role;
 -- A restarted scheduler has no reason to create another poll for already queued work.
 if public.pothead_menu_v2_customer_recovery_worker('schedule','{"limit":100}') is distinct from '0'::jsonb then raise exception 'duplicate poll on restart';end if;
 for i in 1..50 loop
  r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
  if r is null or r='null'::jsonb or r->>'reservationId' is distinct from h::text then raise exception 'restart lost queued event';end if;
  job_id:=r->>'id';
  if job_id=first_job then
   if r->>'attempt' is distinct from '2' or (r->>'lease')::uuid is not distinct from stale_lease then raise exception 'interrupted lease not reclaimed';end if;
   begin perform public.pothead_menu_v2_customer_recovery_worker('finish',jsonb_build_object('job',job_id,'lease',stale_lease,'facts',facts));raise exception 'interrupted lease still accepted';exception when raise_exception then if sqlerrm<>'PH_JOB_LEASE_LOST' then raise;end if;end;
  end if;
  r2:=public.pothead_menu_v2_customer_recovery_worker('finish',jsonb_build_object('job',job_id,'lease',r->>'lease','facts',facts));
  if r2->>'code'='confirm_once' then confirmed:=confirmed+1;
  elsif r2->>'code'='already_confirmed' then replayed:=replayed+1;
  else raise exception 'unexpected recovery decision';end if;
 end loop;
 r:=public.pothead_menu_v2_customer_recovery_worker('claim','{}');
 if r is not null and r<>'null'::jsonb then raise exception 'unexpected remaining claim';end if;
 reset role;
 if confirmed<>1 or replayed<>49 or (select count(*) from pothead_private.menu_v2_customer_payment_jobs where reservation_id=h and state='done')<>50 or (select count(*) from pothead_private.menu_v2_customer_test_paid where reservation_id=h)<>1 or (select count(*) from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=h)<>1 or not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h and state='consumed') then raise exception 'backlog settlement invariant failed';end if;
 raise notice 'PAY-08 PASS: 50 queued events survive simulated 15-minute interruption, one settlement, 49 replays, zero outstanding';
end $$;
rollback;
