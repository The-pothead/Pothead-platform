\set ON_ERROR_STOP on
begin;
do $$
declare d uuid:='41000000-0000-4000-8000-000000000001'; s uuid; k uuid:=gen_random_uuid(); k2 uuid:=gen_random_uuid(); p uuid:='20000000-0000-4000-8000-000000000002'; c jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]'; q jsonb; facts jsonb; paid jsonb; expired jsonb; r jsonb; n bigint; b record; o uuid;
begin
 if has_function_privilege('anon','pothead_private.apply_test_payment_observation(uuid,text,text,jsonb)','EXECUTE') or has_function_privilege('authenticated','pothead_private.apply_test_payment_observation(uuid,text,text,jsonb)','EXECUTE') or has_function_privilege('service_role','pothead_private.apply_test_payment_observation(uuid,text,text,jsonb)','EXECUTE') then raise exception 'payment observation exposed';end if;
 select id into s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),p,'purchase',2,100,'CI payment conversion','00000000-0000-4000-8000-000000000001');
 select count(*) into n from pothead_private.orders;
 perform set_config('pothead.test_demo_booked',(select coalesce(sum(subtotal_cents),0)::text from pothead_private.orders where drop_id=d and mode='demo' and status<>'cancelled'),true);
 q:=pothead_private.reserve_test_payment(d,s,k,c);
 perform pothead_private.payment_begin_create(k);perform pothead_private.payment_attach_session(k,'cs_test_conversion');
 facts:=jsonb_build_object('id','cs_test_conversion','livemode',false,'mode','payment','status','open','payment_status','unpaid','currency','usd','amount_subtotal',1000,'amount_total',1000,'client_reference_id',k::text,'metadata',jsonb_build_object('reservation_id',k::text,'environment','pothead-test'),'expires_at',(q->>'expiresAt')::bigint,'payment_intent',null,'total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
 paid:=facts||'{"status":"complete","payment_status":"paid","payment_intent":"pi_fixture"}'::jsonb;
 expired:=facts||'{"status":"expired","payment_status":"unpaid"}'::jsonb;
 r:=pothead_private.apply_test_payment_observation(k,'evt_wait','cs_test_conversion',facts);
 if r->>'decision'<>'wait' then raise exception 'unpaid was not wait'; end if;
 r:=pothead_private.apply_test_payment_observation(k,'evt_mismatch','cs_test_conversion',paid||'{"amount_total":999}'::jsonb);
 if r->>'decision'<>'manual_review' then raise exception 'mismatched paid accepted';end if;
 if (select count(*) from pothead_private.orders)<>n then raise exception 'unverified order created';end if;
 r:=pothead_private.apply_test_payment_observation(k,'evt_paid','cs_test_conversion',paid);
 if r->>'decision'<>'confirm_once' then raise exception 'conversion failed: %',r;end if;
 o:=(r->>'order_id')::uuid;
 if r<>pothead_private.apply_test_payment_observation(k,'evt_paid','cs_test_conversion',paid) then raise exception 'event replay changed';end if;
 if (pothead_private.apply_test_payment_observation(k,'evt_paid_again','cs_test_conversion',paid)->>'decision')<>'already_confirmed' then raise exception 'payment replay failed';end if;
 if (pothead_private.apply_test_payment_observation(k,'evt_old_expiry','cs_test_conversion',expired)->>'decision')<>'manual_review' then raise exception 'contradictory expiry accepted';end if;
 if (select count(*) from pothead_private.orders)<>n+1 or not exists(select 1 from pothead_private.orders where id=o and mode='stripe_test' and status='confirmed' and subtotal_cents=1000) then raise exception 'wrong order';end if;
 select * into b from pothead_private.stock_balance(p);
 if b.on_hand<>2 or b.reserved<>1 or pothead_private.held_capacity(d,s,'classic')<>0 then raise exception 'reservation transfer mismatch';end if;
 if (select count(*) from pothead_private.stock_order_events where order_id=o and kind='reserve')<>2 then raise exception 'order requirement audit mismatch';end if;
 q:=pothead_private.reserve_test_payment(d,s,k2,c);
 perform pothead_private.payment_begin_create(k2);perform pothead_private.payment_attach_session(k2,'cs_test_expiry');
 expired:=expired||jsonb_build_object('id','cs_test_expiry','client_reference_id',k2::text,'metadata',jsonb_build_object('reservation_id',k2::text,'environment','pothead-test'),'expires_at',(q->>'expiresAt')::bigint);
 r:=pothead_private.apply_test_payment_observation(k2,'evt_expired','cs_test_expiry',expired);
 begin perform pothead_private.apply_test_payment_observation(k2,'evt_paid','cs_test_expiry',expired);raise exception 'event binding conflict accepted';exception when raise_exception then if sqlerrm<>'PH_EVENT_CONFLICT' then raise;end if;end;
 if r->>'decision'<>'release_once' or r<>pothead_private.apply_test_payment_observation(k2,'evt_expired','cs_test_expiry',expired) then raise exception 'expiry replay failed';end if;
 if (pothead_private.apply_test_payment_observation(k2,'evt_expired_again','cs_test_expiry',expired)->>'decision')<>'already_released' then raise exception 'duplicate expiry failed';end if;
 if (pothead_private.apply_test_payment_observation(k2,'evt_late_paid','cs_test_expiry',expired||'{"status":"complete","payment_status":"paid","payment_intent":"pi_late"}'::jsonb)->>'decision')<>'manual_review' then raise exception 'late payment accepted';end if;
 select * into b from pothead_private.stock_balance(p);
 if b.on_hand<>2 or b.reserved<>1 or (select count(*) from pothead_private.orders)<>n+1 then raise exception 'late expiry balance mismatch';end if;
 perform set_config('pothead.test_paid_order',o::text,true);
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$
declare o uuid:=current_setting('pothead.test_paid_order')::uuid; q jsonb; d uuid:='41000000-0000-4000-8000-000000000001';
begin
 q:=public.pothead_preview_kitchen(d,null,'confirmed',0);
 if not exists(select 1 from jsonb_array_elements(q->'queue') where value->>'id'=o::text and value->>'mode'='stripe_test') then raise exception 'paid test order missing kitchen';end if;
 begin perform public.pothead_preview_transition(o,'cancelled'); raise exception 'paid order cancelled without refund';exception when raise_exception then if sqlerrm<>'PH_REFUND_REQUIRED' then raise;end if;end;
 perform public.pothead_preview_transition(o,'preparing');perform public.pothead_preview_transition(o,'ready');perform public.pothead_preview_transition(o,'collected');
 q:=public.pothead_preview_finance(d,0);
 if (q->'sales'->>'booked_cents')::bigint<>current_setting('pothead.test_demo_booked')::bigint then raise exception 'stripe test included in demo financial total';end if;
 raise notice 'PH-031B PASS: verified conversion, event and payment replay, expiry, late payment review, kitchen fulfillment and refund gate';
end $$;
reset role;
rollback;
