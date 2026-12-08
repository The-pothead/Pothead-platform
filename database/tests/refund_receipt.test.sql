\set ON_ERROR_STOP on
begin;
do $$ begin
 if has_function_privilege('anon','public.pothead_preview_checkout_reserve(uuid,uuid,uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_checkout_worker(text,uuid,text)','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_checkout_reserve(uuid,uuid,uuid,jsonb)','EXECUTE') then raise exception 'checkout grant leak';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ begin
 begin perform public.pothead_preview_checkout_reserve(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'[]');raise exception 'disabled checkout accepted';exception when raise_exception then if sqlerrm<>'PH_CHECKOUT_DISABLED' then raise;end if;end;
end $$;
reset role;
update pothead_private.commerce_control set checkout_enabled=true,worker_enabled=true;
insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),'20000000-0000-4000-8000-000000000002','purchase',1,50,'CI checkout','00000000-0000-4000-8000-000000000001');
select set_config('pothead.checkout_slot',(select id::text from pothead_private.pickup_slots where drop_id='41000000-0000-4000-8000-000000000001' order by starts_at limit 1),true);
select set_config('pothead.checkout_key',gen_random_uuid()::text,true);
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_checkout_reserve(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'[]');raise exception 'nonowner checkout accepted';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ declare q jsonb;d uuid:='41000000-0000-4000-8000-000000000001';s uuid:=current_setting('pothead.checkout_slot')::uuid;k uuid:=current_setting('pothead.checkout_key')::uuid;c jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]';begin
 q:=public.pothead_preview_checkout_reserve(d,s,k,c);
 if q->>'phase'<>'unstarted' or (q->>'subtotalCents')::int<>1000 or q<>public.pothead_preview_checkout_reserve(d,s,k,c) then raise exception 'checkout reserve mismatch';end if;
end $$;
reset role;
set local role service_role;
do $$ declare k uuid:=current_setting('pothead.checkout_key')::uuid;q jsonb;begin
 q:=public.pothead_checkout_worker('begin',k,null);
 if q->>'phase'<>'creating' then raise exception 'create phase mismatch';end if;
 q:=public.pothead_checkout_worker('attach',k,'cs_test_checkout');
 if q->>'phase'<>'attached' or q->>'sessionId'<>'cs_test_checkout' then raise exception 'attach mismatch';end if;
 if q<>public.pothead_checkout_worker('attach',k,'cs_test_checkout') then raise exception 'attach retry mismatch';end if;
 raise notice 'PH-033B PASS: gated owner reserve, service-only begin/attach, exact retry';
end $$;

do $$ declare k uuid:=current_setting('pothead.checkout_key')::uuid;q jsonb;f jsonb;r jsonb;oid text;begin
 if has_function_privilege('anon','public.pothead_checkout_status_worker(uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_checkout_status_worker(uuid,jsonb)','EXECUTE') then raise exception 'status worker grant leak';end if;
 q:=public.pothead_checkout_status_worker(k,null);
 if q->>'sessionId'<>'cs_test_checkout' or q->'receipt'<>'null'::jsonb then raise exception 'unpaid receipt exposed';end if;
 f:=jsonb_build_object('id','cs_test_checkout','livemode',false,'mode','payment','status','complete','payment_status','paid','currency','usd','amount_subtotal',1000,'amount_total',1000,'client_reference_id',k::text,'metadata',jsonb_build_object('reservation_id',k::text,'environment','pothead-test'),'expires_at', (pothead_private.checkout_worker('attach',k,'cs_test_checkout')->>'expiresAt')::bigint,'payment_intent','pi_checkoutreceipt','total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
 r:=public.pothead_checkout_status_worker(k,f);
 if r->>'decision'<>'confirm_once' or r->'receipt'->>'status'<>'confirmed' or (r->'receipt'->>'subtotalCents')::int<>1000 then raise exception 'receipt mismatch: %',r;end if;
 oid:=r->'receipt'->>'orderId';
 r:=public.pothead_checkout_status_worker(k,f);
 if r->>'decision'<>'already_confirmed' or r->'receipt'->>'orderId'<>oid then raise exception 'receipt replay mismatch';end if;
 if public.pothead_checkout_status_worker(gen_random_uuid(),null) is not null then raise exception 'unknown hold returned';end if;
 raise notice 'PH-033E1 PASS: protected receipt, verified conversion and duplicate-safe refresh';
end $$;
reset role;

do $$ declare h uuid:=current_setting('pothead.checkout_key')::uuid;o uuid;a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();q jsonb;f jsonb;r jsonb;begin
 select converted_order_id into strict o from pothead_private.payment_holds where id=h;
 q:=pothead_private.checkout_receipt(h)->'receipt';
 if (q->>'refundedCents')::int is distinct from 0 or (q->>'netPaidCents')::int is distinct from 1000 then raise exception 'initial receipt refund balance mismatch';end if;
 perform pothead_private.approve_test_refund(a,o,300,false,'CI receipt partial');
 q:=pothead_private.checkout_receipt(h)->'receipt';
 if (q->>'pendingRefundCents')::int is distinct from 300 or (q->>'netPaidCents')::int is distinct from 1000 then raise exception 'pending refund reduced receipt';end if;
 q:=pothead_private.begin_test_refund(a);
 f:=jsonb_build_object('object','refund','id','re_receiptpartial','amount',300,'currency','usd','payment_intent',q->>'paymentIntent','metadata',jsonb_build_object('refund_request_id',a::text,'environment','pothead-test'),'status','succeeded');
 r:=pothead_private.apply_test_refund(a,'evt_receipt_partial',f);
 if r->>'outcome'<>'succeeded' then raise exception 'partial refund failed';end if;
 q:=pothead_private.checkout_receipt(h)->'receipt';
 if q->>'status'<>'confirmed' or (q->>'refundedCents')::int is distinct from 300 or (q->>'netPaidCents')::int is distinct from 700 or (q->>'pendingRefundCents')::int is distinct from 0 then raise exception 'partial receipt mismatch: %',q;end if;
 perform pothead_private.approve_test_refund(b,o,700,true,'CI receipt cancellation');
 q:=pothead_private.begin_test_refund(b);
 f:=jsonb_build_object('object','refund','id','re_receiptcancel','amount',700,'currency','usd','payment_intent',q->>'paymentIntent','metadata',jsonb_build_object('refund_request_id',b::text,'environment','pothead-test'),'status','succeeded');
 r:=pothead_private.apply_test_refund(b,'evt_receipt_cancel',f);
 if r->>'outcome'<>'succeeded' then raise exception 'cancellation refund failed';end if;
 q:=pothead_private.checkout_receipt(h)->'receipt';
 if q->>'status'<>'cancelled' or (q->>'refundedCents')::int is distinct from 1000 or (q->>'netPaidCents')::int is distinct from 0 then raise exception 'cancelled receipt mismatch: %',q;end if;
 raise notice 'PH-033E2 PASS: pending, partial and full refund receipt totals; cancellation status';
end $$;
rollback;
