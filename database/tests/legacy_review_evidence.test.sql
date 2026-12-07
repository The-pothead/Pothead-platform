\set ON_ERROR_STOP on
begin;
update pothead_private.commerce_control set worker_enabled=true,edge_scheduler_enabled=true,edge_scheduler_digest=repeat('a',64);
do $$ declare d uuid:='41000000-0000-4000-8000-000000000001';s uuid;k uuid:=gen_random_uuid();k2 uuid:=gen_random_uuid();p uuid:='20000000-0000-4000-8000-000000000002';q jsonb;j jsonb;r jsonb;report jsonb;scan jsonb;f jsonb;cart jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]';begin
 if has_function_privilege('anon','public.pothead_unknown_creation_worker(text,text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.pothead_unknown_creation_worker(text,text,jsonb)','EXECUTE') or has_table_privilege('service_role','pothead_private.unknown_creation_scans','SELECT') then raise exception 'scan grant leak';end if;
 select id into s from pothead_private.pickup_slots where drop_id=d order by starts_at limit 1;
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),p,'purchase',2,100,'CI scan','00000000-0000-4000-8000-000000000001');
 perform pothead_private.reserve_test_payment(d,s,k,cart);perform pothead_private.payment_begin_create(k);
 update pothead_private.payment_holds set created_epoch=created_epoch-2500,expires_epoch=expires_epoch-2500 where id=k;
 perform pothead_private.schedule_payment_recovery(10);j:=pothead_private.claim_payment_job();perform pothead_private.finish_payment_job(j->>'id',(j->>'lease')::uuid,null);
 q:=public.pothead_unknown_creation_worker('next',null,null);
 if q->>'holdId'<>k::text then raise exception 'unknown scan candidate missing';end if;
 scan:=jsonb_build_object('windowStart',(q->>'windowStart')::bigint,'windowEnd',(q->>'windowEnd')::bigint,'pages',1,'scanned',3,'matches',0,'complete',true,'sessionId',null);
 r:=public.pothead_unknown_creation_worker('record',q->>'jobId',scan);
 if r->>'outcome'<>'no_match_review' or (select state from pothead_private.payment_holds where id=k)<>'held' or public.pothead_unknown_creation_worker('next',null,null) is not null then raise exception 'no-match released or rescanned';end if;
 perform pothead_private.reserve_test_payment(d,s,k2,cart);perform pothead_private.payment_begin_create(k2);
 update pothead_private.payment_holds set created_epoch=created_epoch-2500,expires_epoch=expires_epoch-2500 where id=k2;
 perform pothead_private.schedule_payment_recovery(10);j:=pothead_private.claim_payment_job();perform pothead_private.finish_payment_job(j->>'id',(j->>'lease')::uuid,null);
 q:=public.pothead_unknown_creation_worker('next',null,null);
 scan:=jsonb_build_object('windowStart',(q->>'windowStart')::bigint,'windowEnd',(q->>'windowEnd')::bigint,'pages',1,'scanned',2,'matches',1,'complete',true,'sessionId','cs_test_discovered');
 r:=public.pothead_unknown_creation_worker('record',q->>'jobId',scan);
 if r->>'outcome'<>'candidate_queued' or r<>public.pothead_unknown_creation_worker('record',q->>'jobId',scan) or (select phase from pothead_private.payment_holds where id=k2)<>'creating' then raise exception 'discovery bound or replayed prematurely';end if;
 j:=pothead_private.claim_payment_job();
 if j->>'kind'<>'poll' or j->>'sessionId'<>'cs_test_discovered' then raise exception 'missing authoritative poll';end if;
 f:=jsonb_build_object('id','cs_test_discovered','livemode',false,'mode','payment','status','expired','payment_status','unpaid','currency','usd','amount_subtotal',1000,'amount_total',1000,'client_reference_id',k2::text,'metadata',jsonb_build_object('reservation_id',k2::text,'environment','pothead-test'),'expires_at',(select expires_epoch from pothead_private.payment_holds where id=k2),'payment_intent',null,'total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
 r:=pothead_private.finish_payment_job(j->>'id',(j->>'lease')::uuid,f);
 if r->>'code'<>'release_once' or (select state from pothead_private.payment_holds where id=k2)<>'released' or (select state from pothead_private.payment_holds where id=k)<>'held' then raise exception 'verified expiry release failed: %',r;end if;
 -- 028 owner report must surface scan evidence without exposing service secrets.
 perform set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
 report:=public.pothead_preview_payments(d,0);
 if not exists(select 1 from jsonb_array_elements(report->'review_jobs') x where x->>'hold_id'=k::text and x->>'disposition'='retain_pending_authoritative_evidence' and x->>'held_quantity'='1' and x->>'held_cents'='1000' and x->'discovery'->>'complete'='true' and x->'discovery'->>'matches'='0' and x->'discovery'->>'outcome'='no_match_review' and not(x->'discovery'?'session_id')) then raise exception 'legacy review evidence missing';end if;
 if (select state from pothead_private.payment_holds where id=k)<>'held' then raise exception 'owner report mutated retained hold';end if;
 raise notice 'PH-034E PASS: owner-scoped legacy evidence and retained disposition, positive match still requires authoritative poll';
 raise notice 'PH-033F2 PASS: unmatched review retained, matched discovery requires authoritative poll, idempotent audit and verified expiry';
end $$;
rollback;
