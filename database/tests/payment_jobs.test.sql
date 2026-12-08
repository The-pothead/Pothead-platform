\set ON_ERROR_STOP on
begin;
do $$
declare d uuid:='41000000-0000-4000-8000-000000000001';s uuid;k uuid:=gen_random_uuid();k2 uuid:=gen_random_uuid();p uuid:='20000000-0000-4000-8000-000000000002';q jsonb;j jsonb;j2 jsonb;r jsonb;facts jsonb;cart jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]';n bigint;
begin
 if has_function_privilege('anon','pothead_private.enqueue_payment_event(text,uuid,text)','EXECUTE') or has_function_privilege('authenticated','pothead_private.finish_payment_job(text,uuid,jsonb)','EXECUTE') or has_function_privilege('service_role','pothead_private.claim_payment_job()','EXECUTE') then raise exception 'worker exposed';end if;
 select id into s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),p,'purchase',2,100,'CI worker','00000000-0000-4000-8000-000000000001');
 q:=pothead_private.reserve_test_payment(d,s,k,cart);perform pothead_private.payment_begin_create(k);
 facts:=jsonb_build_object('id','cs_test_recovered','livemode',false,'mode','payment','status','complete','payment_status','paid','currency','usd','amount_subtotal',1000,'amount_total',1000,'client_reference_id',k::text,'metadata',jsonb_build_object('reservation_id',k::text,'environment','pothead-test'),'expires_at',(q->>'expiresAt')::bigint,'payment_intent','pi_recovered','total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
 if pothead_private.enqueue_payment_event('evt_worker',k,'cs_test_recovered')<>'queued' then raise exception 'enqueue failed';end if;
 perform pothead_private.enqueue_payment_event('evt_worker',k,'cs_test_recovered');
 if (select count(*) from pothead_private.payment_jobs)<>1 then raise exception 'duplicate event';end if;
 j:=pothead_private.claim_payment_job();
 if j->>'id'<>'evt_worker' or pothead_private.claim_payment_job() is not null then raise exception 'double claim';end if;
 update pothead_private.payment_jobs set lease_until=clock_timestamp()-interval '1 second' where id='evt_worker';
 j2:=pothead_private.claim_payment_job();
 if j2->>'lease'=j->>'lease' or (j2->>'attempt')::int<>2 then raise exception 'lease not reclaimed';end if;
 begin perform pothead_private.finish_payment_job('evt_worker',(j->>'lease')::uuid,facts);raise exception 'stale worker committed';exception when raise_exception then if sqlerrm<>'PH_JOB_LEASE_LOST' then raise;end if;end;
 select count(*) into n from pothead_private.orders;
 r:=pothead_private.finish_payment_job('evt_worker',(j2->>'lease')::uuid,facts);
 if r->>'code'<>'confirm_once' or (select count(*) from pothead_private.orders)<>n+1 then raise exception 'recovery conversion failed: %',r;end if;
 if pothead_private.enqueue_payment_event('evt_worker',k,'cs_test_recovered')<>'done' then raise exception 'acknowledged event requeued';end if;
 q:=pothead_private.reserve_test_payment(d,s,k2,cart);
 update pothead_private.payment_holds set created_epoch=created_epoch-2200,expires_epoch=expires_epoch-2200 where id=k2;
 if pothead_private.schedule_payment_recovery(10)<>1 then raise exception 'unsent not scheduled';end if;
 j:=pothead_private.claim_payment_job();
 if j->>'kind'<>'unsent' then raise exception 'wrong recovery kind';end if;
 r:=pothead_private.finish_payment_job(j->>'id',(j->>'lease')::uuid,null);
 if r->>'code'<>'unsent_released' then raise exception 'unsent not released';end if;
 perform pothead_private.enqueue_payment_event('evt_missing',gen_random_uuid(),'cs_test_missing');
 j:=pothead_private.claim_payment_job();
 if pothead_private.fail_payment_job(j->>'id',(j->>'lease')::uuid)<>'queued' then raise exception 'retry failed';end if;
 update pothead_private.payment_jobs set due_at=clock_timestamp(),attempts=7 where id='evt_missing';
 j:=pothead_private.claim_payment_job();
 if pothead_private.fail_payment_job(j->>'id',(j->>'lease')::uuid)<>'review' then raise exception 'retry exhaustion not escalated';end if;
 raise notice 'PH-031C PASS: event dedup, lease reclaim/fencing, missing create response recovery, atomic ack, unsent recovery, retry exhaustion';
end $$;
rollback;
