\set ON_ERROR_STOP on
begin;
\ir menu_v2_stock_fixture.sql
do $$
declare d uuid:='52000000-0000-4000-8000-000000000001';s uuid;session uuid:=gen_random_uuid();h uuid;paid uuid;req jsonb;q jsonb;k jsonb;dem jsonb;charge_snapshot jsonb;p jsonb;facts jsonb;sid text;i integer;n bigint:=floor(extract(epoch from clock_timestamp()));role_name text;proof text:=repeat('a',64);
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(role_name,'pothead_private.menu_v2_customer_payment_quotes','SELECT,INSERT,UPDATE,DELETE') or has_table_privilege(role_name,'pothead_private.menu_v2_customer_payment_outcomes','SELECT,INSERT,UPDATE,DELETE') or has_table_privilege(role_name,'pothead_private.menu_v2_customer_test_paid','SELECT,INSERT,UPDATE,DELETE') or
  has_function_privilege(role_name,'pothead_private.menu_v2_customer_stage_payment(uuid,text,uuid,jsonb,text)','EXECUTE') or has_function_privilege(role_name,'pothead_private.menu_v2_customer_begin_payment(uuid,text,uuid)','EXECUTE') or has_function_privilege(role_name,'pothead_private.menu_v2_customer_attach_payment(uuid,text)','EXECUTE') or has_function_privilege(role_name,'pothead_private.menu_v2_customer_reconcile_payment(uuid,jsonb)','EXECUTE') or has_function_privilege(role_name,'pothead_private.menu_v2_customer_cancel_unsent(uuid,text,uuid)','EXECUTE') then raise exception 'customer payment grant leak: %',role_name;end if;
 end loop;
 update pothead_private.menu_v2_customer_control set enabled=true;
 update pothead_private.drops set sales_open_at=clock_timestamp()-interval '1 hour' where id=d;
 perform pothead_private.menu_v2_customer_publish(d,1);
 select id into strict s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 perform pothead_private.menu_v2_customer_session_issue(session,proof,n);
 req:=jsonb_build_object('dropId',d,'version',d::text||':1','potatoes','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb,'extras','{}'::jsonb);
 q:='{"jumboPotatoes":1,"subtotalCents":1348,"containers":1,"dessertServings":0,"lines":[{"recipeKey":"build_your_own"}],"demand":{"butter":8,"mac_and_cheese":88},"beverages":{"bottled_water":1},"sideServings":{"side_mac_and_cheese":1,"side_chips":1}}';
 k:=jsonb_build_object('version',d::text||':1','previewOnly',true,'jumboPotatoes',1,'subtotalCents',1348,'separateContainers',1,'tickets','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb);
 dem:='{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||s::text,1);
 charge_snapshot:=jsonb_build_object('currency','usd','version',d::text||':1','policy','{"id":"fixture_only","revision":1,"mode":"fictional_no_tax","rateBasisPoints":0,"rounding":"order_half_up"}'::jsonb,'lines','[{"id":"fixture","kind":"potato","key":"build_your_own","label":"Fixture charge","cents":1348,"taxable":false}]'::jsonb,'taxableCents',0,'subtotalCents',1348,'taxCents',0,'totalCents',1348);
 h:=gen_random_uuid();
 perform pothead_private.menu_v2_customer_reserve(session,proof,h,d,1,s,req,q,k,dem);
 begin perform pothead_private.menu_v2_customer_stage_payment(session,proof,h,charge_snapshot,'https://fixture.vercel.app');raise exception 'disabled payment staged';exception when raise_exception then if sqlerrm<>'PH_V2_CUSTOMER_PAYMENT_DISABLED' then raise;end if;end;
 if pothead_private.menu_v2_customer_cancel_unsent(session,proof,h)->>'state'<>'released' or pothead_private.menu_v2_customer_cancel_unsent(session,proof,h)->>'state'<>'released' then raise exception 'unsent cancellation replay failed';end if;
 update pothead_private.menu_v2_customer_control set payment_enabled=true;
 h:=gen_random_uuid();
 perform pothead_private.menu_v2_customer_reserve(session,proof,h,d,1,s,req,q,k,dem);
 perform pothead_private.menu_v2_customer_stage_payment(session,proof,h,charge_snapshot,'https://fixture.vercel.app');
 if pothead_private.menu_v2_customer_cancel_unsent(session,proof,h)->>'state'<>'released' then raise exception 'staged unsent cancellation failed';end if;
 begin perform pothead_private.menu_v2_customer_begin_payment(session,proof,h);raise exception 'released hold began payment';exception when raise_exception then if sqlerrm<>'PH_INVALID_CUSTOMER_PAYMENT' then raise;end if;end;
 for i in 1..2 loop
  h:=gen_random_uuid();sid:='cs_test_customerfixture'||i;
  perform pothead_private.menu_v2_customer_reserve(session,proof,h,d,1,s,req,q,k,dem);
  begin perform pothead_private.menu_v2_customer_stage_payment(session,repeat('b',64),h,charge_snapshot,'https://fixture.vercel.app');raise exception 'wrong payment proof accepted';exception when raise_exception then if sqlerrm<>'PH_CHECKOUT_SESSION_REQUIRED' then raise;end if;end;
  begin perform pothead_private.menu_v2_customer_stage_payment(session,proof,h,charge_snapshot||'{"totalCents":1}','https://fixture.vercel.app');raise exception 'price manipulation accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_CUSTOMER_PAYMENT' then raise;end if;end;
  begin perform pothead_private.menu_v2_customer_stage_payment(session,proof,h,charge_snapshot,'https://the-pothead.vercel.app');raise exception 'production origin accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_CUSTOMER_PAYMENT' then raise;end if;end;
  p:=pothead_private.menu_v2_customer_stage_payment(session,proof,h,charge_snapshot,'https://fixture.vercel.app');
  if p is distinct from pothead_private.menu_v2_customer_stage_payment(session,proof,h,charge_snapshot,'https://fixture.vercel.app') then raise exception 'stage replay mismatch';end if;
  begin perform pothead_private.menu_v2_customer_stage_payment(session,proof,h,charge_snapshot,'https://changed.vercel.app');raise exception 'changed quote accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
  if pothead_private.menu_v2_customer_begin_payment(session,proof,h)->>'phase'<>'creating' or pothead_private.menu_v2_customer_begin_payment(session,proof,h)->>'phase'<>'creating' then raise exception 'begin replay failed';end if;
  begin perform pothead_private.menu_v2_customer_cancel_unsent(session,proof,h);raise exception 'attempted payment released';exception when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise;end if;end;
  begin update pothead_private.menu_v2_customer_allocations set state='consumed' where id=h;raise exception 'unverified payment consumed stock';exception when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise;end if;end;
  facts:=jsonb_build_object('id',sid,'livemode',false,'mode','payment','currency','usd','client_reference_id',h,'metadata',jsonb_build_object('reservation_id',h,'environment','pothead-v2-customer-test'),'amount_subtotal',1348,'amount_total',1348,'expires_at',p->'expires_epoch','total_details','{"amount_tax":0,"amount_discount":0,"amount_shipping":0}'::jsonb,'status','open','payment_status','unpaid','payment_intent',null);
  if pothead_private.menu_v2_customer_reconcile_payment(h,facts||'{"amount_total":1}')->>'decision'<>'manual_review' or pothead_private.menu_v2_customer_reconcile_payment(h,facts||'{"livemode":true}')->>'decision'<>'manual_review' or pothead_private.menu_v2_customer_reconcile_payment(h,jsonb_set(facts,'{metadata,environment}','"pothead-v2-test"'))->>'decision'<>'manual_review' then raise exception 'invalid provider evidence accepted';end if;
  if exists(select 1 from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=h) then raise exception 'invalid evidence changed outcome';end if;
  if i=1 then
   if pothead_private.menu_v2_customer_reconcile_payment(h,facts)->>'decision'<>'wait' then raise exception 'open provider checkout not waiting';end if;
   if pothead_private.menu_v2_customer_attach_payment(h,sid)->>'session_id'<>sid then raise exception 'attach replay failed';end if;
   begin perform pothead_private.menu_v2_customer_attach_payment(h,'cs_test_different');raise exception 'changed provider session attached';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
   if pothead_private.menu_v2_customer_reconcile_payment(h,facts||'{"status":"expired","payment_intent":"pi_uncertain"}')->>'decision'<>'manual_review' then raise exception 'uncertain intent released';end if;
   update pothead_private.menu_v2_customer_control set enabled=false,payment_enabled=false;
   facts:=facts||'{"status":"expired"}';
   if pothead_private.menu_v2_customer_reconcile_payment(h,facts)->>'decision'<>'release_once' or pothead_private.menu_v2_customer_reconcile_payment(h,facts)->>'decision'<>'already_released' then raise exception 'expired replay failed';end if;
   if not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h and state='released') or exists(select 1 from pothead_private.menu_v2_customer_test_paid where reservation_id=h) then raise exception 'verified expiry not atomic';end if;
   if pothead_private.menu_v2_customer_reconcile_payment(h,facts||'{"status":"complete","payment_status":"paid","payment_intent":"pi_late"}')->>'decision'<>'manual_review' then raise exception 'contradictory payment accepted';end if;
   update pothead_private.menu_v2_customer_control set enabled=true,payment_enabled=true;
  else
   paid:=h;
   -- Payment settlement must survive both gate shutdown and browser revocation.
   perform pothead_private.menu_v2_customer_session_revoke(session,proof);
   update pothead_private.menu_v2_customer_control set enabled=false,payment_enabled=false;
   facts:=facts||'{"status":"complete","payment_status":"paid","payment_intent":"pi_customerfixture"}';
   if pothead_private.menu_v2_customer_reconcile_payment(h,facts)->>'decision'<>'confirm_once' or pothead_private.menu_v2_customer_reconcile_payment(h,facts)->>'decision'<>'already_confirmed' then raise exception 'paid reconciliation replay failed';end if;
   if not exists(select 1 from pothead_private.menu_v2_customer_test_paid where reservation_id=h and menu_v2_customer_test_paid.amounts=charge_snapshot and kitchen=k) or not exists(select 1 from pothead_private.menu_v2_customer_allocations where id=h and state='consumed') then raise exception 'paid snapshot or consumed allocation missing';end if;
   begin update pothead_private.menu_v2_customer_allocations set state='released' where id=h;raise exception 'paid capacity released';exception when raise_exception then if sqlerrm<>'PH_PAYMENT_REVIEW' then raise;end if;end;
   if pothead_private.menu_v2_customer_reconcile_payment(h,facts||'{"status":"expired","payment_status":"unpaid","payment_intent":null}')->>'decision'<>'manual_review' then raise exception 'contradictory expiry accepted';end if;
  end if;
 end loop;
 if (select count(*) from pothead_private.menu_v2_customer_test_paid where reservation_id=paid)<>1 then raise exception 'duplicate paid snapshot';end if;
end $$;
rollback;
