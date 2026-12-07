\set ON_ERROR_STOP on
begin;
do $$ begin
 if (select notification_capture_enabled from pothead_private.commerce_control where singleton) then raise exception 'notification capture must default off';end if;
 if has_table_privilege('anon','pothead_private.notification_intents','SELECT') or has_table_privilege('authenticated','pothead_private.notification_intents','SELECT') or has_table_privilege('service_role','pothead_private.notification_intents','INSERT') or has_function_privilege('authenticated','pothead_private.capture_order_notification()','EXECUTE') then raise exception 'notification grants leaked';end if;
end $$;
update pothead_private.commerce_control set notification_capture_enabled=true where singleton;
do $$
declare d uuid:='41000000-0000-4000-8000-000000000001';s uuid;k uuid:=gen_random_uuid();k2 uuid:=gen_random_uuid();p uuid:='20000000-0000-4000-8000-000000000002';q jsonb;facts jsonb;cart jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]';r jsonb;
begin
 if has_function_privilege('anon','pothead_private.apply_test_refund(uuid,text,jsonb)','EXECUTE') or has_function_privilege('authenticated','pothead_private.approve_test_refund(uuid,uuid,bigint,boolean,text)','EXECUTE') or has_function_privilege('service_role','pothead_private.begin_test_refund(uuid)','EXECUTE') then raise exception 'refund primitive exposed';end if;
 select id into s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),p,'purchase',2,100,'CI refunds','00000000-0000-4000-8000-000000000001');
 foreach k in array array[k,k2] loop
  q:=pothead_private.reserve_test_payment(d,s,k,cart);
  perform pothead_private.payment_begin_create(k);
  perform pothead_private.payment_attach_session(k,'cs_test_'||replace(k::text,'-',''));
  facts:=jsonb_build_object('id','cs_test_'||replace(k::text,'-',''),'livemode',false,'mode','payment','status','complete','payment_status','paid','currency','usd','amount_subtotal',1000,'amount_total',1000,'client_reference_id',k::text,'metadata',jsonb_build_object('reservation_id',k::text,'environment','pothead-test'),'expires_at',(q->>'expiresAt')::bigint,'payment_intent','pi_'||replace(k::text,'-',''),'total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
  r:=pothead_private.apply_test_payment_observation(k,'evt_'||replace(k::text,'-',''),facts->>'id',facts);
  if r->>'decision'<>'confirm_once' then raise exception 'fixture payment failed';end if;
 end loop;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare o uuid;o2 uuid;ids uuid[];p uuid:='20000000-0000-4000-8000-000000000002';a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();c uuid:=gen_random_uuid();q jsonb;f jsonb;r jsonb;bal record;
begin
 select array_agg(id order by id) into ids from pothead_private.orders where mode='stripe_test';o:=ids[1];o2:=ids[2];
 q:=pothead_private.approve_test_refund(a,o,300,false,'CI partial');
 if q<>pothead_private.approve_test_refund(a,o,300,false,'CI partial') then raise exception 'approval replay';end if;
 begin perform pothead_private.approve_test_refund(gen_random_uuid(),o,100,false,'parallel');raise exception 'second pending refund accepted';exception when raise_exception then if sqlerrm<>'PH_REFUND_REVIEW' then raise;end if;end;
 q:=pothead_private.begin_test_refund(a);
 f:=jsonb_build_object('object','refund','id','re_partial','amount',300,'currency','usd','payment_intent',q->>'paymentIntent','metadata',jsonb_build_object('refund_request_id',a::text,'environment','pothead-test'),'status','pending');
 r:=pothead_private.apply_test_refund(a,'evt_partial_pending',f);
 if r->>'outcome'<>'pending' then raise exception 'pending mismatch';end if;
 f:=f||'{"status":"succeeded"}'::jsonb;
 r:=pothead_private.apply_test_refund(a,'evt_partial_done',f);
 if r->>'outcome'<>'succeeded' or r<>pothead_private.apply_test_refund(a,'evt_partial_done',f) then raise exception 'partial replay';end if;
 if (select status from pothead_private.orders where id=o)<>'confirmed' then raise exception 'partial cancelled order';end if;
 if (select count(*) from pothead_private.notification_intents where order_id=o and kind='order_confirmed')<>1 or (select count(*) from pothead_private.notification_intents where refund_request_id=a and kind='refund_succeeded')<>1 then raise exception 'confirmation/refund intent absent or duplicated';end if;
 begin perform pothead_private.approve_test_refund(gen_random_uuid(),o,701,true,'too much');raise exception 'overrefund accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_REFUND' then raise;end if;end;
 q:=pothead_private.approve_test_refund(b,o,700,true,'CI cancel');
 begin perform pothead_private.transition_demo_order(o,'preparing');raise exception 'prep during cancellation';exception when raise_exception then if sqlerrm<>'PH_CANCELLATION_PENDING' then raise;end if;end;
 q:=pothead_private.begin_test_refund(b);
 f:=jsonb_build_object('object','refund','id','re_cancel','amount',700,'currency','usd','payment_intent',q->>'paymentIntent','metadata',jsonb_build_object('refund_request_id',b::text,'environment','pothead-test'),'status','succeeded');
 r:=pothead_private.apply_test_refund(b,'evt_cancel_done',f);
 if r->>'outcome'<>'succeeded' or (select status from pothead_private.orders where id=o)<>'cancelled' then raise exception 'cancel failed';end if;
 if (pothead_private.apply_test_refund(b,'evt_cancel_again',f)->>'outcome')<>'already_applied' then raise exception 'cancel replay failed';end if;
 if (select count(*) from pothead_private.notification_intents where order_id=o and kind='order_cancelled')<>1 or (select count(*) from pothead_private.notification_intents where refund_request_id=b)<>1 then raise exception 'cancellation/refund intent duplicate or absent';end if;
 select * into bal from pothead_private.stock_balance(p);
 if bal.on_hand<>2 or bal.reserved<>1 then raise exception 'cancellation stock mismatch';end if;
 perform pothead_private.transition_demo_order(o2,'preparing');
 begin perform pothead_private.approve_test_refund(gen_random_uuid(),o2,1000,true,'too late');raise exception 'prepared cancellation accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_REFUND' then raise;end if;end;
 q:=pothead_private.approve_test_refund(c,o2,1000,false,'CI goodwill after preparation');q:=pothead_private.begin_test_refund(c);
 f:=jsonb_build_object('object','refund','id','re_prepared','amount',1000,'currency','usd','payment_intent',q->>'paymentIntent','metadata',jsonb_build_object('refund_request_id',c::text,'environment','pothead-test'),'status','succeeded');
 if (pothead_private.apply_test_refund(c,'evt_prepared_done',f)->>'outcome')<>'succeeded' then raise exception 'prepared goodwill failed';end if;
 select * into bal from pothead_private.stock_balance(p);
 if bal.on_hand<>1 or bal.reserved<>0 or (select status from pothead_private.orders where id=o2)<>'preparing' then raise exception 'prepared stock incorrectly restored';end if;
 if (pothead_private.apply_test_refund(c,'evt_conflicting_failure',f||'{"status":"failed"}')->>'outcome')<>'manual_review' then raise exception 'terminal contradiction accepted';end if;
 perform pothead_private.transition_demo_order(o2,'ready');
 perform pothead_private.transition_demo_order(o2,'ready');
 if (select count(*) from pothead_private.notification_intents where order_id=o2 and kind='pickup_ready')<>1 then raise exception 'ready event absent or duplicated';end if;
 if (select count(*) from pothead_private.notification_intents where order_id in (o,o2))<>7 then raise exception 'unexpected notification count';end if;
 if exists(select 1 from pothead_private.notification_intents n join pothead_private.orders x on x.id=n.order_id where x.mode<>'stripe_test') then raise exception 'demo notification';end if;
 raise notice 'PH-040A PASS: dormant private capture; verified order, refund, cancellation and ready events; repeat-safe';
end $$;
rollback;
