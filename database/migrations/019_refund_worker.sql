-- PH-033C: fenced refund processing. Separate default-false gate.
begin;
alter table pothead_private.commerce_control add column refund_worker_enabled boolean not null default false;
create table pothead_private.refund_jobs(
 request_id uuid primary key references pothead_private.refund_requests(id) on delete restrict,
 state text not null default 'queued' check(state in ('queued','running','done','review')),
 failures integer not null default 0 check(failures between 0 and 8),
 due_at timestamptz not null default clock_timestamp(),
 lease_token uuid,lease_until timestamptz,
 result_code text,
 check((state='running' and lease_token is not null and lease_until is not null) or (state<>'running' and lease_token is null and lease_until is null))
);
create index refund_jobs_due_idx on pothead_private.refund_jobs(state,due_at,lease_until);
alter table pothead_private.refund_jobs enable row level security;
revoke all on pothead_private.refund_jobs from public,anon,authenticated,service_role;
create function pothead_private.require_refund_worker() returns void
language plpgsql stable security invoker set search_path='' as $$
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and worker_enabled and refund_worker_enabled) then raise exception 'PH_REFUND_WORKER_DISABLED';end if;
end $$;
create function pothead_private.schedule_refund_jobs(p_limit integer) returns integer
language plpgsql volatile security invoker set search_path='' as $$
declare n integer;
begin
 perform pothead_private.require_refund_worker();
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'PH_INVALID_RECOVERY_LIMIT';end if;
 insert into pothead_private.refund_jobs(request_id)
 select r.id from pothead_private.refund_requests r where r.state in ('requested','submitting','pending','requires_action') and not exists(select 1 from pothead_private.refund_jobs j where j.request_id=r.id) order by r.created_at,r.id limit p_limit on conflict do nothing;
 get diagnostics n=row_count;return n;
end $$;
create function pothead_private.claim_refund_job() returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare j pothead_private.refund_jobs%rowtype;q jsonb;
begin
 perform pothead_private.require_refund_worker();
 select * into j from pothead_private.refund_jobs where (state='queued' and due_at<=clock_timestamp()) or (state='running' and lease_until<=clock_timestamp()) order by due_at,request_id limit 1 for update skip locked;
 if not found then return null;end if;
 -- Each abandoned lease is a failure; do not retry indefinitely.
 if j.state='running' and j.failures>=7 then
  update pothead_private.refund_jobs set state='review',failures=8,lease_token=null,lease_until=null,result_code='retry_exhausted' where request_id=j.request_id;
  return null;
 end if;
 q:=pothead_private.refund_quote(j.request_id);
 if q->>'state' in ('requested','submitting') then q:=pothead_private.begin_test_refund(j.request_id);end if;
 if q->>'state' not in ('submitting','pending','requires_action') then
  update pothead_private.refund_jobs set state=case when q->>'state' in ('succeeded','failed','canceled') then 'done' else 'review' end,lease_token=null,lease_until=null,result_code=coalesce(q->>'state','missing_quote') where request_id=j.request_id;
  return null;
 end if;
 update pothead_private.refund_jobs set state='running',failures=failures+case when j.state='running' then 1 else 0 end,lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '90 seconds' where request_id=j.request_id returning * into j;
 return jsonb_build_object('requestId',j.request_id,'lease',j.lease_token,'quote',q);
end $$;
create function pothead_private.finish_refund_job(p_id uuid,p_lease uuid,p_facts jsonb) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare j pothead_private.refund_jobs%rowtype;r jsonb;code text;target text;event_id text;
begin
 perform pothead_private.require_refund_worker();
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 select * into j from pothead_private.refund_jobs where request_id=p_id for update;
 if not found or j.state<>'running' or j.lease_token is distinct from p_lease or j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 event_id:='reconcile_refund_'||replace(p_lease::text,'-','');
 r:=pothead_private.apply_test_refund(p_id,event_id,p_facts);
 code:=r->>'outcome';
 target:=case when code='pending' then 'queued' when code in ('succeeded','failed','canceled','already_applied') then 'done' else 'review' end;
 if j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 update pothead_private.refund_jobs set state=target,failures=0,lease_token=null,lease_until=null,result_code=code,due_at=clock_timestamp()+interval '5 minutes' where request_id=p_id;
 return jsonb_build_object('state',target,'code',code);
end $$;
create function pothead_private.fail_refund_job(p_id uuid,p_lease uuid) returns text
language plpgsql volatile security invoker set search_path='' as $$
declare j pothead_private.refund_jobs%rowtype;target text;
begin
 perform pothead_private.require_refund_worker();
 select * into j from pothead_private.refund_jobs where request_id=p_id for update;
 if not found or j.state<>'running' or j.lease_token is distinct from p_lease or j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 target:=case when j.failures>=7 then 'review' else 'queued' end;
 update pothead_private.refund_jobs set state=target,failures=failures+1,lease_token=null,lease_until=null,result_code=case when target='review' then 'retry_exhausted' else 'retryable_failure' end,due_at=clock_timestamp()+make_interval(secs=>least(900,15*(1<<(j.failures+1)))) where request_id=p_id;
 return target;
end $$;
-- Existing owner approval switch governs new requests, not recovery of old ones.
create function pothead_private.refund_worker(p_action text,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 perform pothead_private.require_refund_worker();
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or pg_column_size(p_payload)>12288 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 case p_action
 when 'schedule' then
  if not(p_payload?'limit') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return to_jsonb(pothead_private.schedule_refund_jobs((p_payload->>'limit')::integer));
 when 'claim' then
  if p_payload<>'{}'::jsonb then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return pothead_private.claim_refund_job();
 when 'finish' then
  if not(p_payload ?& array['request','lease','facts']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return pothead_private.finish_refund_job((p_payload->>'request')::uuid,(p_payload->>'lease')::uuid,p_payload->'facts');
 when 'fail' then
  if not(p_payload ?& array['request','lease']) or (select count(*) from jsonb_object_keys(p_payload))<>2 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  return to_jsonb(pothead_private.fail_refund_job((p_payload->>'request')::uuid,(p_payload->>'lease')::uuid));
 else raise exception 'PH_INVALID_WORKER_REQUEST';
 end case;
end $$;
create function public.pothead_refund_worker(p_action text,p_payload jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.refund_worker(p_action,p_payload); $$;
revoke all on function pothead_private.require_refund_worker(),pothead_private.schedule_refund_jobs(integer),pothead_private.claim_refund_job(),pothead_private.finish_refund_job(uuid,uuid,jsonb),pothead_private.fail_refund_job(uuid,uuid),pothead_private.refund_worker(text,jsonb),public.pothead_refund_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.refund_worker(text,jsonb),public.pothead_refund_worker(text,jsonb) to service_role;
-- Include queue status in existing owner snapshot, without exposing leases.
create or replace function pothead_private.preview_payments(p_drop uuid,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or not exists(select 1 from pothead_private.drops where id=p_drop) or p_offset is null or p_offset not between 0 and 1000000 then raise exception 'PH_INVALID_PAYMENT_FILTER';end if;
 with scoped as materialized(select * from pothead_private.payment_holds where drop_id=p_drop),
 paid as materialized(
 select h.id as hold_id,o.id as order_id,o.status,o.quantity_potatoes,o.subtotal_cents,
 coalesce((select sum(r.amount_cents) from pothead_private.refund_requests r where r.order_id=o.id and r.state='succeeded'),0) as refunded,
 coalesce((select sum(r.amount_cents) from pothead_private.refund_requests r where r.order_id=o.id and r.state not in ('succeeded','failed','canceled')),0) as outstanding,
 exists(select 1 from pothead_private.refund_requests r where r.order_id=o.id and r.state not in ('succeeded','failed','canceled')) or exists(select 1 from pothead_private.refund_requests r join pothead_private.refund_observations x on x.request_id=r.id where r.order_id=o.id and x.outcome='manual_review') as blocked
 from scoped h join pothead_private.orders o on o.id=h.converted_order_id where h.state='converted' and o.mode='stripe_test'
 ), refunds as materialized(select r.* from pothead_private.refund_requests r join paid p on p.order_id=r.order_id),
 jobs as materialized(select j.* from pothead_private.payment_jobs j join scoped h on h.id=j.hold_id where j.state='review'),
 observations as materialized(select x.* from pothead_private.refund_observations x join refunds r on r.id=x.request_id where x.outcome='manual_review')
 select jsonb_build_object(
 'approval_enabled',(select refund_approval_enabled from pothead_private.commerce_control where singleton),
 'summary',jsonb_build_object('held',(select count(*) from scoped where state='held'),'held_potatoes',(select coalesce(sum(quantity),0) from scoped where state='held'),'held_cents',(select coalesce(sum(subtotal_cents),0) from scoped where state='held'),'paid_cents',(select coalesce(sum(subtotal_cents),0) from paid),'refunded_cents',(select coalesce(sum(refunded),0) from paid),'outstanding_refund_cents',(select coalesce(sum(outstanding),0) from paid),'review_jobs',(select count(*) from jobs),'refund_reviews',(select count(*) from observations)),
 'hold_count',(select count(*) from scoped),'paid_count',(select count(*) from paid),'refund_count',(select count(*) from refunds),'job_count',(select count(*) from jobs),'observation_count',(select count(*) from observations),
 'unknown_hold_review_count',(select count(*) from pothead_private.payment_jobs j where state='review' and not exists(select 1 from pothead_private.payment_holds h where h.id=j.hold_id)),
 'holds',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select id,state,phase,quantity,subtotal_cents,expires_epoch,converted_order_id from scoped order by created_epoch desc,id limit 25 offset p_offset) a),
 'paid',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select *,greatest(0,subtotal_cents-refunded-outstanding) as refundable_cents from paid order by order_id limit 25 offset p_offset) a),
 'refunds',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select r.id,r.order_id,r.amount_cents,r.cancel_order,r.state,r.reason,r.created_at,j.state as worker_state,j.result_code as worker_result from refunds r left join pothead_private.refund_jobs j on j.request_id=r.id order by r.created_at desc,r.id limit 25 offset p_offset) a),
 'review_jobs',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select id,hold_id,kind,result_code,attempts from jobs order by created_at desc,id limit 25 offset p_offset) a),
 'refund_reviews',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select event_id,request_id,outcome,observed_at from observations order by observed_at desc,event_id limit 25 offset p_offset) a)
 ) into result;
 return result;
end $$;

commit;
