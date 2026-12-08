-- PH-034D: guarded refund worker, no Stripe calls or ledger adjustments.
-- Default false preserves existing worker while the tested replacement is staged.
begin;
alter table pothead_private.commerce_control add column refund_preflight_required boolean not null default false;
create function pothead_private.refund_preflight_context(p_id uuid,p_lease uuid) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare j pothead_private.refund_jobs%rowtype;r pothead_private.refund_requests%rowtype;h pothead_private.payment_holds%rowtype;q jsonb;oid uuid;blocked boolean;
begin
 perform pothead_private.require_refund_worker();
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 select * into j from pothead_private.refund_jobs where request_id=p_id for update;
 if not found or j.state<>'running' or j.lease_token is distinct from p_lease or j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 select order_id into oid from pothead_private.refund_requests where id=p_id;
 perform 1 from pothead_private.orders where id=oid for update;
 select * into r from pothead_private.refund_requests where id=p_id for update;
 select * into h from pothead_private.payment_holds where converted_order_id=oid and state='converted';
 if r.state is distinct from 'submitting' or r.stripe_refund_id is not null or h.id is null or h.payment_intent_id is null then raise exception 'PH_REFUND_REVIEW';end if;
 blocked:=exists(select 1 from pothead_private.external_audit_jobs a where a.hold_id=h.id and a.review_latched)
 or exists(select 1 from pothead_private.refund_requests x where x.order_id=oid and x.id<>p_id and (x.state not in ('succeeded','failed','canceled') or x.stripe_refund_id is null))
 or exists(select 1 from pothead_private.refund_observations x join pothead_private.refund_requests prior on prior.id=x.request_id where prior.order_id=oid and x.outcome='manual_review');
 q:=jsonb_build_object('paymentIntent',h.payment_intent_id,'grossCents',h.subtotal_cents,'refunds',coalesce((select jsonb_agg(jsonb_build_object('id',x.stripe_refund_id,'requestId',x.id,'amountCents',x.amount_cents,'state',x.state) order by x.id) from pothead_private.refund_requests x where x.order_id=oid and x.id<>p_id),'[]'::jsonb));
 return jsonb_build_object('blocked',blocked,'audit',q,'quote',pothead_private.refund_quote(p_id));
end $$;
create function pothead_private.block_refund_preflight(p_id uuid,p_lease uuid) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
begin
 perform pothead_private.refund_preflight_context(p_id,p_lease);
 update pothead_private.refund_requests set state='review',updated_at=clock_timestamp() where id=p_id and state='submitting' and stripe_refund_id is null;
 if not found then raise exception 'PH_REFUND_REVIEW';end if;
 update pothead_private.refund_jobs set state='review',lease_token=null,lease_until=null,result_code='external_preflight_review' where request_id=p_id;
 return jsonb_build_object('state','review','code','external_preflight_review');
end $$;
revoke all on function pothead_private.refund_preflight_context(uuid,uuid),pothead_private.block_refund_preflight(uuid,uuid) from public,anon,authenticated,service_role;
create or replace function pothead_private.refund_worker(p_action text,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare j jsonb; c jsonb;
begin
 perform pothead_private.require_refund_worker();
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or pg_column_size(p_payload)>12288 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 case p_action
 when 'schedule' then
  if not(p_payload?'limit') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return to_jsonb(pothead_private.schedule_refund_jobs((p_payload->>'limit')::integer));
 when 'claim' then
  if exists(select 1 from pothead_private.commerce_control where singleton and refund_preflight_required) then raise exception 'PH_REFUND_PREFLIGHT_REQUIRED';end if;
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return pothead_private.claim_refund_job();
 when 'claim_guarded' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  j:=pothead_private.claim_refund_job();
  if j is null or j->'quote'->>'refundId' is not null then return j;end if;
  c:=pothead_private.refund_preflight_context((j->>'requestId')::uuid,(j->>'lease')::uuid);
  return j||jsonb_build_object('preflight',c);
 when 'authorize_submit' then
  if not(p_payload ?& array['request','lease','context']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  c:=pothead_private.refund_preflight_context((p_payload->>'request')::uuid,(p_payload->>'lease')::uuid);
  return to_jsonb(c=p_payload->'context' and c->>'blocked'='false' and exists(select 1 from pothead_private.refund_jobs x where x.request_id=(p_payload->>'request')::uuid and x.lease_until>clock_timestamp()+interval '15 seconds'));
 when 'preflight_review' then
  if not(p_payload ?& array['request','lease']) or (select count(*) from jsonb_object_keys(p_payload))<>2 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return pothead_private.block_refund_preflight((p_payload->>'request')::uuid,(p_payload->>'lease')::uuid);
 when 'finish' then
  if not(p_payload ?& array['request','lease','facts']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return pothead_private.finish_refund_job((p_payload->>'request')::uuid,(p_payload->>'lease')::uuid,p_payload->'facts');
 when 'fail' then
  if not(p_payload ?& array['request','lease']) or (select count(*) from jsonb_object_keys(p_payload))<>2 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return to_jsonb(pothead_private.fail_refund_job((p_payload->>'request')::uuid,(p_payload->>'lease')::uuid));
 else raise exception 'PH_INVALID_WORKER_REQUEST';
 end case;
end $$;

commit;
