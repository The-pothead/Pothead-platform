\set ON_ERROR_STOP on
begin;
do $$ declare d uuid:='41000000-0000-4000-8000-000000000001';s uuid;k uuid:=gen_random_uuid();p uuid:='20000000-0000-4000-8000-000000000002';q jsonb;facts jsonb;r jsonb;begin
 if has_function_privilege('anon','public.pothead_external_audit_worker(text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_external_audit_worker(text,jsonb)','EXECUTE') or has_table_privilege('service_role','pothead_private.external_audit_observations','INSERT') or has_function_privilege('anon','public.pothead_preview_external_reviews(uuid,integer)','EXECUTE') then raise exception 'audit grant leak';end if;
 select id into s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),p,'purchase',1,100,'CI audit','00000000-0000-4000-8000-000000000001');
 q:=pothead_private.reserve_test_payment(d,s,k,'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]');
 perform pothead_private.payment_begin_create(k);
 perform pothead_private.payment_attach_session(k,'cs_test_'||replace(k::text,'-',''));
 facts:=jsonb_build_object('id','cs_test_'||replace(k::text,'-',''),'livemode',false,'mode','payment','status','complete','payment_status','paid','currency','usd','amount_subtotal',1000,'amount_total',1000,'client_reference_id',k::text,'metadata',jsonb_build_object('reservation_id',k::text,'environment','pothead-test'),'expires_at',(q->>'expiresAt')::bigint,'payment_intent','pi_'||replace(k::text,'-',''),'total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
 r:=pothead_private.apply_test_payment_observation(k,'evt_'||replace(k::text,'-',''),facts->>'id',facts);
 if r->>'decision'<>'confirm_once' then raise exception 'audit fixture payment failed';end if;
 perform set_config('pothead.audit_hold',k::text,true);
end $$;
set local role service_role;
do $$ begin
 begin perform public.pothead_external_audit_worker('claim','{}');raise exception 'disabled audit accepted';exception when raise_exception then if sqlerrm<>'PH_EXTERNAL_AUDIT_DISABLED' then raise;end if;end;
end $$;
reset role;
update pothead_private.commerce_control set worker_enabled=true,edge_scheduler_enabled=true,edge_scheduler_digest=repeat('a',64),external_audit_enabled=true;
set local role service_role;
do $$ declare j jsonb;begin
 j:=public.pothead_external_audit_worker('claim','{}');
 if j->>'holdId' is distinct from current_setting('pothead.audit_hold') or j->'quote'->>'grossCents' is distinct from '1000' then raise exception 'missing audit quote %',j;end if;
 perform set_config('pothead.audit_old',j::text,true);
 if public.pothead_external_audit_worker('claim','{}') is not null then raise exception 'double claim';end if;
end $$;
reset role;
update pothead_private.external_audit_jobs set lease_until=clock_timestamp()-interval '1 second';
set local role service_role;
do $$ declare oldj jsonb:=current_setting('pothead.audit_old')::jsonb;j jsonb;r jsonb;facts jsonb;begin
 j:=public.pothead_external_audit_worker('claim','{}');
 if j->>'lease' is not distinct from oldj->>'lease' or j->'quote' is distinct from oldj->'quote' then raise exception 'audit lease not fenced';end if;
 facts:=jsonb_build_object('paymentIntent',j->'quote'->>'paymentIntent','grossCents',1000,'stripeSucceededRefundCents',300,'localSucceededRefundCents',0,'issues',jsonb_build_array(jsonb_build_object('kind','external_refund','id','re_CIExternal','amountCents',300,'status','succeeded')),'decision','review');
 begin perform public.pothead_external_audit_worker('finish',jsonb_build_object('hold',j->>'holdId','lease',oldj->>'lease','result',facts));raise exception 'stale lease accepted';exception when raise_exception then if sqlerrm<>'PH_JOB_LEASE_LOST' then raise;end if;end;
 begin perform public.pothead_external_audit_worker('finish',jsonb_build_object('hold',j->>'holdId','lease',j->>'lease','result',facts||'{"localSucceededRefundCents":1}'::jsonb));raise exception 'bad totals accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_WORKER_REQUEST' then raise;end if;end;
 r:=public.pothead_external_audit_worker('finish',jsonb_build_object('hold',j->>'holdId','lease',j->>'lease','result',facts));
 if r->>'decision'<>'review' then raise exception 'audit review missing';end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $$ declare k uuid:=current_setting('pothead.audit_hold')::uuid;o uuid;d uuid;r jsonb;begin
 select converted_order_id,drop_id into o,d from pothead_private.payment_holds where id=k;
 if not (select review_latched from pothead_private.external_audit_jobs where hold_id=k) or (select count(*) from pothead_private.external_audit_observations where hold_id=k)<>1 then raise exception 'audit history not durable';end if;
 if (select status from pothead_private.orders where id=o)<>'confirmed' or exists(select 1 from pothead_private.refund_requests where order_id=o) then raise exception 'audit changed order or refund ledger';end if;
 begin perform pothead_private.approve_test_refund(gen_random_uuid(),o,100,false,'CI must block');raise exception 'review refund accepted';exception when raise_exception then if sqlerrm<>'PH_REFUND_REVIEW' then raise;end if;end;
 r:=public.pothead_preview_external_reviews(d,0);
 if r->>'review_count'<>'1' or r->'reviews'->0->>'order_id'<>o::text then raise exception 'owner review report missing';end if;
 -- Before 026 the main report has no external_reviews field; after 026 assert integration.
 r:=public.pothead_preview_payments(d,0);
 if r ? 'external_reviews' then
  if r->'external_reviews'->>'review_count'<>'1' or not exists(select 1 from jsonb_array_elements(r->'paid') x where x->>'order_id'=o::text and x->>'blocked'='true') then raise exception 'integrated owner report does not block refund';end if;
  if not public.pothead_edge_authorize('audit',repeat('a',64)) or public.pothead_edge_authorize('audit',repeat('b',64)) then raise exception 'audit scheduler gate failed';end if;
 end if;
end $$;
update pothead_private.external_audit_jobs set due_at=clock_timestamp();
set local role service_role;
do $$ declare j jsonb;r jsonb;begin
 j:=public.pothead_external_audit_worker('claim','{}');
 r:=public.pothead_external_audit_worker('finish',jsonb_build_object('hold',j->>'holdId','lease',j->>'lease','result',jsonb_build_object('paymentIntent',j->'quote'->>'paymentIntent','grossCents',1000,'stripeSucceededRefundCents',0,'localSucceededRefundCents',0,'issues','[]'::jsonb,'decision','matched')));
 if r->>'decision'<>'matched' then raise exception 'matched scan not recorded';end if;
end $$;
reset role;
do $$ declare k uuid:=current_setting('pothead.audit_hold')::uuid;begin
 if not (select review_latched from pothead_private.external_audit_jobs where hold_id=k) or (select count(*) from pothead_private.external_audit_observations where hold_id=k)<>2 then raise exception 'clean scan silently cleared review';end if;
 raise notice 'PH-034B PASS: private durable audit, disabled gate, lease fencing, strict totals, sticky review, approval guard, owner report';
end $$;
rollback;
