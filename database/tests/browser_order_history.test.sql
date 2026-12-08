\set ON_ERROR_STOP on
begin;
update pothead_private.commerce_control set browser_checkout_enabled=true,browser_history_enabled=true,checkout_enabled=true,worker_enabled=true where singleton;
insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),'20000000-0000-4000-8000-000000000002','purchase',2,100,'CI history','00000000-0000-4000-8000-000000000001');
select set_config('pothead.checkout_slot',(select id::text from pothead_private.pickup_slots where drop_id='41000000-0000-4000-8000-000000000001' order by starts_at limit 1),true);
-- CI-only synthetic owner fixture, matching existing fulfillment regression suite.
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ declare c text:=repeat('d',64);n text:=repeat('e',64);other text:=repeat('f',64);h uuid;o uuid;q jsonb;facts jsonb;r jsonb;begin
 if has_function_privilege('anon','public.pothead_browser_order_history(text)','EXECUTE') or has_function_privilege('authenticated','public.pothead_browser_order_history(text)','EXECUTE') or has_table_privilege('service_role','pothead_private.guest_passes','SELECT') then raise exception 'history grant leak';end if;
 perform public.pothead_issue_browser_checkout(c,null);
 perform public.pothead_issue_browser_checkout(other,null);
 q:=public.pothead_paid_guest_contact_reserve(c,'41000000-0000-4000-8000-000000000001',current_setting('pothead.checkout_slot')::uuid,'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]','{"firstName":"Test","lastName":"","email":"test@example.invalid","phone":"+19035550123","vehicleMake":"Ford","vehicleModel":"F-150","vehicleColor":"White","emailMarketingOptIn":false}');
 h:=(q->>'reservationId')::uuid;
 if jsonb_array_length(public.pothead_browser_order_history(c)->'receipts')<>0 then raise exception 'unpaid receipt exposed';end if;
 perform pothead_private.payment_begin_create(h);
 perform pothead_private.payment_attach_session(h,'cs_test_'||replace(h::text,'-',''));
 facts:=jsonb_build_object('id','cs_test_'||replace(h::text,'-',''),'livemode',false,'mode','payment','status','complete','payment_status','paid','currency','usd','amount_subtotal',1000,'amount_total',1000,'client_reference_id',h::text,'metadata',jsonb_build_object('reservation_id',h::text,'environment','pothead-test'),'expires_at',(q->>'expiresAt')::bigint,'payment_intent','pi_'||replace(h::text,'-',''),'total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
 r:=pothead_private.apply_test_payment_observation(h,'evt_'||replace(h::text,'-',''),facts->>'id',facts);
 if r->>'decision'<>'confirm_once' then raise exception 'fixture conversion failed';end if;
 select converted_order_id into o from pothead_private.payment_holds where id=h;
 if public.pothead_browser_order_history(c)->'receipts'->0->>'orderId'<>o::text then raise exception 'current receipt missing';end if;
 begin perform public.pothead_issue_browser_checkout(n,c);raise exception 'active rotation accepted';exception when raise_exception then if sqlerrm<>'PH_EXISTING_ORDER' then raise;end if;end;
 perform pothead_private.transition_demo_order(o,'preparing');perform pothead_private.transition_demo_order(o,'ready');perform pothead_private.transition_demo_order(o,'collected');
 perform public.pothead_issue_browser_checkout(n,c);
 r:=public.pothead_browser_order_history(n);
 if jsonb_array_length(r->'receipts')<>1 or r->'receipts'->0->>'orderId'<>o::text or r->'receipts'->0->>'status'<>'collected' or r::text like '%cs_test_%' or r::text like '%@example.invalid%' or r::text like '%F-150%' then raise exception 'history missing or leaked';end if;
 if jsonb_array_length(public.pothead_browser_order_history(other)->'receipts')<>0 then raise exception 'cross-browser history leak';end if;
 if public.pothead_paid_guest_worker(n,'status',null,null,null)->>'reservationId' is not null then raise exception 'history authorized checkout on prior order';end if;
 update pothead_private.commerce_control set checkout_enabled=false where singleton;
 if public.pothead_browser_order_history(n)<>r then raise exception 'history dependent on checkout gate';end if;
 update pothead_private.guest_passes set expires_at=now()-interval '8 days' where digest=encode(sha256(convert_to(n,'UTF8')),'hex');
 begin perform public.pothead_browser_order_history(n);raise exception 'expired history accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise;end if;end;
 update pothead_private.commerce_control set browser_history_enabled=false where singleton;
 begin perform public.pothead_browser_order_history(c);raise exception 'history gate bypass';exception when raise_exception then if sqlerrm<>'PH_HISTORY_DISABLED' then raise;end if;end;
 raise notice 'PH-050E2 PASS: history scope, rotation, converted receipts, independent gate, expiry, isolation';
end $$;
rollback;
