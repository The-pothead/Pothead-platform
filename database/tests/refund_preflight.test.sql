\set ON_ERROR_STOP on
begin;
do $$ declare d uuid:='41000000-0000-4000-8000-000000000001';s uuid;k uuid:=gen_random_uuid();p uuid:='20000000-0000-4000-8000-000000000002';q jsonb;facts jsonb;r jsonb;begin
 if has_function_privilege('anon','public.pothead_external_audit_worker(text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_external_audit_worker(text,jsonb)','EXECUTE') or has_table_privilege('service_role','pothead_private.external_audit_observations','INSERT') or has_function_privilege('anon','public.pothead_preview_external_reviews(uuid,integer)','EXECUTE') then raise exception 'audit grant leak';end if;
 select id into s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),p,'purchase',1,100,'CI refund preflight','00000000-0000-4000-8000-000000000001');
 q:=pothead_private.reserve_test_payment(d,s,k,'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]');
 perform pothead_private.payment_begin_create(k);
 perform pothead_private.payment_attach_session(k,'cs_test_'||replace(k::text,'-',''));
 facts:=jsonb_build_object('id','cs_test_'||replace(k::text,'-',''),'livemode',false,'mode','payment','status','complete','payment_status','paid','currency','usd','amount_subtotal',1000,'amount_total',1000,'client_reference_id',k::text,'metadata',jsonb_build_object('reservation_id',k::text,'environment','pothead-test'),'expires_at',(q->>'expiresAt')::bigint,'payment_intent','pi_'||replace(k::text,'-',''),'total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
 r:=pothead_private.apply_test_payment_observation(k,'evt_'||replace(k::text,'-',''),facts->>'id',facts);
 if r->>'decision'<>'confirm_once' then raise exception 'audit fixture payment failed';end if;
 perform set_config('pothead.audit_hold',k::text,true);
end $$;

update pothead_private.commerce_control set worker_enabled=true,refund_worker_enabled=true,refund_approval_enabled=true,refund_preflight_required=true;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ declare o uuid;r uuid:=gen_random_uuid();begin
 select converted_order_id into o from pothead_private.payment_holds where id=current_setting('pothead.audit_hold')::uuid;
 perform pothead_private.approve_test_refund(r,o,300,false,'CI preflight');
 perform set_config('pothead.preflight_request',r::text,true);
end $$;
set local role service_role;
do $$ declare j jsonb;c jsonb;r jsonb;begin
 perform public.pothead_refund_worker('schedule','{"limit":10}');
 begin perform public.pothead_refund_worker('claim','{}');raise exception 'legacy claim accepted';exception when raise_exception then if sqlerrm<>'PH_REFUND_PREFLIGHT_REQUIRED' then raise;end if;end;
 j:=public.pothead_refund_worker('claim_guarded','{}');c:=j->'preflight';
 if j->>'requestId' is distinct from current_setting('pothead.preflight_request') or c->>'blocked' is distinct from 'false' or c->'audit'->>'grossCents' is distinct from '1000' or c->'quote' is distinct from j->'quote' then raise exception 'guard context missing %',j;end if;
 if public.pothead_refund_worker('authorize_submit',jsonb_build_object('request',j->>'requestId','lease',j->>'lease','context',c)) is distinct from 'true'::jsonb then raise exception 'valid preflight not authorized';end if;
 if public.pothead_refund_worker('authorize_submit',jsonb_build_object('request',j->>'requestId','lease',j->>'lease','context',c||'{"blocked":true}'::jsonb)) is distinct from 'false'::jsonb then raise exception 'changed context accepted';end if;
 begin perform public.pothead_refund_worker('preflight_review',jsonb_build_object('request',j->>'requestId','lease',gen_random_uuid()));raise exception 'stale review accepted';exception when raise_exception then if sqlerrm<>'PH_JOB_LEASE_LOST' then raise;end if;end;
 r:=public.pothead_refund_worker('preflight_review',jsonb_build_object('request',j->>'requestId','lease',j->>'lease'));
 if r->>'state'<>'review' then raise exception 'review state not persisted';end if;
end $$;
reset role;
do $$ declare r uuid:=current_setting('pothead.preflight_request')::uuid;o uuid;begin
 select order_id into o from pothead_private.refund_requests where id=r;
 if not exists(select 1 from pothead_private.refund_requests where id=r and state='review' and stripe_refund_id is null) or not exists(select 1 from pothead_private.refund_jobs where request_id=r and state='review' and result_code='external_preflight_review') then raise exception 'guard review not durable';end if;
 if (select status from pothead_private.orders where id=o)<>'confirmed' or exists(select 1 from pothead_private.refund_observations where request_id=r) then raise exception 'preflight changed financial or fulfillment state';end if;
 begin perform pothead_private.approve_test_refund(gen_random_uuid(),o,100,false,'must block');raise exception 'second refund accepted';exception when raise_exception then if sqlerrm<>'PH_REFUND_REVIEW' then raise;end if;end;
 raise notice 'PH-034D PASS: guarded claim, old claim denied, context recheck, lease fencing and durable review';
end $$;
rollback;
