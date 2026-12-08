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
 if has_function_privilege('anon','public.pothead_preview_payments(uuid,integer)','EXECUTE') or has_function_privilege('service_role','public.pothead_preview_approve_refund(uuid,uuid,bigint,boolean,text)','EXECUTE') or has_table_privilege('authenticated','pothead_private.commerce_control','UPDATE') then raise exception 'payment dashboard grant leak';end if;
 perform set_config('pothead.test_order',(select id::text from pothead_private.orders where mode='stripe_test' order by id limit 1),true);
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
do $$ begin
 begin perform public.pothead_preview_payments('41000000-0000-4000-8000-000000000001',0);raise exception 'nonowner read';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
 begin perform public.pothead_preview_approve_refund(gen_random_uuid(),current_setting('pothead.test_order')::uuid,100,false,'CI forbidden');raise exception 'nonowner write';exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise;end if;end;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ declare q jsonb;begin
 q:=public.pothead_preview_payments('41000000-0000-4000-8000-000000000001',0);
 if (q->>'approval_enabled')::boolean or (q->'summary'->>'paid_cents')::int<>2000 or (q->>'paid_count')::int<>2 then raise exception 'dashboard totals/gate mismatch';end if;
 if (public.pothead_preview_payments('41000000-0000-4000-8000-000000000002',0)->>'paid_count')::int<>0 then raise exception 'cross-drop payment leak';end if;
 begin perform public.pothead_preview_approve_refund(gen_random_uuid(),current_setting('pothead.test_order')::uuid,100,false,'CI disabled');raise exception 'disabled approval accepted';exception when raise_exception then if sqlerrm<>'PH_REFUND_APPROVAL_DISABLED' then raise;end if;end;
end $$;
reset role;
update pothead_private.commerce_control set refund_approval_enabled=true;
set local role authenticated;
do $$ declare q jsonb;k uuid:=gen_random_uuid();o uuid:=current_setting('pothead.test_order')::uuid;begin
 q:=public.pothead_preview_approve_refund(k,o,300,false,'CI approval');
 if q->>'state'<>'requested' or q<>public.pothead_preview_approve_refund(k,o,300,false,'CI approval') or q?'paymentIntent' then raise exception 'approval replay or data exposure';end if;
 q:=public.pothead_preview_payments('41000000-0000-4000-8000-000000000001',0);
 if (q->'summary'->>'outstanding_refund_cents')::int<>300 or (q->'summary'->>'refunded_cents')::int<>0 or (q->>'refund_count')::int<>1 then raise exception 'pending totals mismatch';end if;
 if not exists(select 1 from jsonb_array_elements(q->'paid') where value->>'order_id'=o::text and (value->>'refundable_cents')::int=700 and (value->>'blocked')::boolean) then raise exception 'refund balance mismatch';end if;
 q:=public.pothead_preview_payments('41000000-0000-4000-8000-000000000001',25);
 if jsonb_array_length(q->'paid')<>0 or (q->'summary'->>'paid_cents')::int<>2000 then raise exception 'pagination changed totals';end if;
 raise notice 'PH-032B PASS: owner-only read and approval, disabled default, test-mode scope, pending balance and pagination';
end $$;
reset role;
rollback;
