\set ON_ERROR_STOP on
begin;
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
do $$ begin
 if has_function_privilege('authenticated','public.pothead_refund_worker(text,jsonb)','EXECUTE') or has_table_privilege('service_role','pothead_private.refund_jobs','UPDATE') then raise exception 'refund worker grant leak';end if;
end $$;
set local role service_role;
do $$ begin
 begin perform public.pothead_refund_worker('claim','{}');raise exception 'disabled worker accepted';exception when raise_exception then if sqlerrm<>'PH_REFUND_WORKER_DISABLED' then raise;end if;end;
end $$;
reset role;
update pothead_private.commerce_control set worker_enabled=true,refund_worker_enabled=true;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ declare o uuid;k uuid:=gen_random_uuid();q jsonb;begin
 select id into o from pothead_private.orders where mode='stripe_test' order by id limit 1;
 q:=pothead_private.approve_test_refund(k,o,1000,true,'CI worker cancel');
 perform set_config('pothead.refund_request',k::text,true);
end $$;
set local role service_role;
do $$ declare j jsonb;k uuid:=current_setting('pothead.refund_request')::uuid;begin
 if public.pothead_refund_worker('schedule','{"limit":100}')<>'1'::jsonb then raise exception 'schedule mismatch';end if;
 j:=public.pothead_refund_worker('claim','{}');
 if j->'quote'->>'state'<>'submitting' or j->'quote'->>'firstSubmitEpoch' is null then raise exception 'begin not persisted';end if;
 perform set_config('pothead.refund_job',j::text,true);
end $$;
reset role;
update pothead_private.refund_jobs set lease_until=clock_timestamp()-interval '1 second';
set local role service_role;
do $$ declare oldj jsonb:=current_setting('pothead.refund_job')::jsonb;j jsonb;k uuid:=current_setting('pothead.refund_request')::uuid;f jsonb;r jsonb;begin
 j:=public.pothead_refund_worker('claim','{}');
 if j->>'lease'=oldj->>'lease' or j->'quote'<>oldj->'quote' then raise exception 'retry changed quote';end if;
 f:=jsonb_build_object('object','refund','id','re_worker','amount',1000,'currency','usd','payment_intent',j->'quote'->>'paymentIntent','metadata',jsonb_build_object('refund_request_id',k::text,'environment','pothead-test'),'status','pending');
 begin perform public.pothead_refund_worker('finish',jsonb_build_object('request',k,'lease',oldj->>'lease','facts',f));raise exception 'stale worker accepted';exception when raise_exception then if sqlerrm<>'PH_JOB_LEASE_LOST' then raise;end if;end;
 r:=public.pothead_refund_worker('finish',jsonb_build_object('request',k,'lease',j->>'lease','facts',f));
 if r->>'state'<>'queued' or r->>'code'<>'pending' then raise exception 'pending not queued';end if;
end $$;
reset role;
update pothead_private.refund_jobs set due_at=clock_timestamp();
set local role service_role;
do $$ declare j jsonb;k uuid:=current_setting('pothead.refund_request')::uuid;f jsonb;r jsonb;begin
 j:=public.pothead_refund_worker('claim','{}');
 if j->'quote'->>'refundId'<>'re_worker' or j->'quote'->>'state'<>'pending' then raise exception 'must retrieve existing refund';end if;
 f:=jsonb_build_object('object','refund','id','re_worker','amount',1000,'currency','usd','payment_intent',j->'quote'->>'paymentIntent','metadata',jsonb_build_object('refund_request_id',k::text,'environment','pothead-test'),'status','succeeded');
 r:=public.pothead_refund_worker('finish',jsonb_build_object('request',k,'lease',j->>'lease','facts',f));
 if r->>'state'<>'done' or r->>'code'<>'succeeded' then raise exception 'refund success not applied';end if;
end $$;
reset role;
do $$ declare k uuid:=current_setting('pothead.refund_request')::uuid; o uuid; bal record;begin
 select order_id into o from pothead_private.refund_requests where id=k and state='succeeded';
 if o is null or (select status from pothead_private.orders where id=o)<>'cancelled' then raise exception 'cancellation not atomic';end if;
 select * into bal from pothead_private.stock_balance('20000000-0000-4000-8000-000000000002');
 if bal.on_hand<>2 or bal.reserved<>1 then raise exception 'refund stock mismatch';end if;
 raise notice 'PH-033C PASS: service-only gates, persisted submit, lease reclaim, stale worker blocked, pending poll, atomic cancellation';
end $$;
rollback;
