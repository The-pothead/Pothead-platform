-- PH-034B: durable sandbox audit queue and sticky external-review guard.
-- Candidate only. No Stripe calls, financial ledger changes, or stock release.
begin;
alter table pothead_private.commerce_control add column external_audit_enabled boolean not null default false;
create table pothead_private.external_audit_jobs(
 hold_id uuid primary key references pothead_private.payment_holds(id) on delete restrict,
 due_at timestamptz not null default clock_timestamp(),
 lease_token uuid unique,
 lease_until timestamptz,
 quote jsonb,
 review_latched boolean not null default false,
 last_checked_at timestamptz,
 check((lease_token is null and lease_until is null and quote is null) or (lease_token is not null and lease_until is not null and quote is not null))
);
create index external_audit_due_idx on pothead_private.external_audit_jobs(due_at,lease_until);
create table pothead_private.external_audit_observations(
 id uuid primary key,
 hold_id uuid not null references pothead_private.external_audit_jobs(hold_id) on delete restrict,
 decision text not null check(decision in ('matched','review')),
 stripe_refunded_cents bigint not null check(stripe_refunded_cents between 0 and 1200000000),
 local_refunded_cents bigint not null check(local_refunded_cents between 0 and 4000000),
 issues jsonb not null check(jsonb_typeof(issues)='array' and jsonb_array_length(issues)<=901),
 observed_at timestamptz not null default clock_timestamp(),
 check((decision='matched')=(jsonb_array_length(issues)=0))
);
create index external_audit_observation_hold_idx on pothead_private.external_audit_observations(hold_id,observed_at desc);
alter table pothead_private.external_audit_jobs enable row level security;
alter table pothead_private.external_audit_observations enable row level security;
revoke all on pothead_private.external_audit_jobs,pothead_private.external_audit_observations from public,anon,authenticated,service_role;

-- Defer any unsettled local refund; it belongs to the existing leased worker.
-- No raw Stripe responses or customer fields are included in the snapshot.
create function pothead_private.external_audit_quote(p_hold uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('paymentIntent',h.payment_intent_id,'grossCents',h.subtotal_cents,'refunds',
 coalesce((select jsonb_agg(jsonb_build_object('id',r.stripe_refund_id,'requestId',r.id,'amountCents',r.amount_cents,'state',r.state) order by r.id)
 from pothead_private.refund_requests r where r.order_id=h.converted_order_id),'[]'::jsonb))
 from pothead_private.payment_holds h where h.id=p_hold and h.state='converted' and h.payment_intent_id is not null
 and not exists(select 1 from pothead_private.refund_requests r where r.order_id=h.converted_order_id and (r.state not in ('succeeded','failed','canceled') or r.stripe_refund_id is null));
$$;
create function pothead_private.external_audit_worker(p_action text,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare j pothead_private.external_audit_jobs%rowtype;h pothead_private.payment_holds%rowtype;q jsonb;r jsonb;issue jsonb;issue_kind text;issue_id text;issue_status text;amount bigint;stripe_cents bigint;local_cents bigint;expected_local bigint;decision text;v_count integer;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and worker_enabled and edge_scheduler_enabled and external_audit_enabled) then raise exception 'PH_EXTERNAL_AUDIT_DISABLED';end if;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or pg_column_size(p_payload)>262144 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 if p_action='claim' and p_payload='{}'::jsonb then
  insert into pothead_private.external_audit_jobs(hold_id)
  select ph.id from pothead_private.payment_holds ph where ph.state='converted' and ph.payment_intent_id is not null and not exists(select 1 from pothead_private.external_audit_jobs a where a.hold_id=ph.id) order by ph.created_epoch,ph.id limit 100 on conflict do nothing;
  select a.* into j from pothead_private.external_audit_jobs a where a.due_at<=clock_timestamp() and (a.lease_until is null or a.lease_until<=clock_timestamp()) and pothead_private.external_audit_quote(a.hold_id) is not null order by a.due_at,a.hold_id limit 1 for update skip locked;
  if not found then return null;end if;
  q:=pothead_private.external_audit_quote(j.hold_id);
  if q is null then return null;end if;
  update pothead_private.external_audit_jobs set quote=q,lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '90 seconds' where hold_id=j.hold_id returning * into j;
  return jsonb_build_object('holdId',j.hold_id,'lease',j.lease_token,'quote',q);
 end if;
 if p_action is distinct from 'finish' or not(p_payload ?& array['hold','lease','result']) or (select count(*) from jsonb_object_keys(p_payload))<>3 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 select * into j from pothead_private.external_audit_jobs where hold_id=(p_payload->>'hold')::uuid for update;
 if not found or j.lease_token is null or j.lease_token is distinct from (p_payload->>'lease')::uuid or j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 select * into h from pothead_private.payment_holds where id=j.hold_id;
 -- Same order lock as approval/settlement; re-read quote after serialization.
 perform 1 from pothead_private.orders where id=h.converted_order_id for update;
 q:=pothead_private.external_audit_quote(j.hold_id);
 if q is distinct from j.quote then
  update pothead_private.external_audit_jobs set lease_token=null,lease_until=null,quote=null,due_at=clock_timestamp()+interval '5 minutes' where hold_id=j.hold_id;
  return jsonb_build_object('decision','stale');
 end if;
 r:=p_payload->'result';
 if jsonb_typeof(r) is distinct from 'object' or not(r ?& array['paymentIntent','grossCents','stripeSucceededRefundCents','localSucceededRefundCents','issues','decision']) or (select count(*) from jsonb_object_keys(r))<>6 or r->'paymentIntent' is distinct from q->'paymentIntent' or r->'grossCents' is distinct from q->'grossCents' or jsonb_typeof(r->'issues') is distinct from 'array' or jsonb_typeof(r->'stripeSucceededRefundCents') is distinct from 'number' or jsonb_typeof(r->'localSucceededRefundCents') is distinct from 'number' then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 stripe_cents:=(r->>'stripeSucceededRefundCents')::bigint;local_cents:=(r->>'localSucceededRefundCents')::bigint;decision:=r->>'decision';
 select coalesce(sum((x->>'amountCents')::bigint) filter(where x->>'state'='succeeded'),0) into expected_local from jsonb_array_elements(q->'refunds') x;
 v_count:=jsonb_array_length(r->'issues');
 if stripe_cents not between 0 and 1200000000 or local_cents<>expected_local or v_count>901 or decision is distinct from (case when v_count=0 then 'matched' else 'review' end) or (decision='matched' and stripe_cents<>local_cents) then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 for issue in select value from jsonb_array_elements(r->'issues') loop
  if jsonb_typeof(issue) is distinct from 'object' or not(issue ?& array['kind','id','amountCents','status']) or (select count(*) from jsonb_object_keys(issue))<>4 or jsonb_typeof(issue->'amountCents') is distinct from 'number' then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  issue_kind:=issue->>'kind';issue_id:=issue->>'id';issue_status:=issue->>'status';amount:=(issue->>'amountCents')::bigint;
  if issue_kind is null or issue_id is null or issue_status is null or length(issue_id)>200 or amount<1 or not (
   (issue_kind in ('external_refund','refund_mismatch','missing_refund') and issue_id ~ '^re_[A-Za-z0-9]+$' and amount<=4000000 and issue_status in ('pending','requires_action','succeeded','failed','canceled'))
   or (issue_kind='dispute' and issue_id ~ '^dp_[A-Za-z0-9]+$' and amount<=4000000 and issue_status in ('warning_needs_response','warning_under_review','warning_closed','needs_response','under_review','won','lost','prevented'))
   or (issue_kind='refund_total_exceeds_gross' and issue_id=q->>'paymentIntent' and amount=stripe_cents and amount>(q->>'grossCents')::bigint and issue_status='review')
  ) then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 end loop;
 if j.lease_until<=clock_timestamp() then raise exception 'PH_JOB_LEASE_LOST';end if;
 insert into pothead_private.external_audit_observations(id,hold_id,decision,stripe_refunded_cents,local_refunded_cents,issues) values(j.lease_token,j.hold_id,decision,stripe_cents,local_cents,r->'issues');
 update pothead_private.external_audit_jobs set review_latched=review_latched or decision='review',last_checked_at=clock_timestamp(),lease_token=null,lease_until=null,quote=null,due_at=clock_timestamp()+interval '1 day' where hold_id=j.hold_id;
 return jsonb_build_object('decision',decision);
end $$;
create function public.pothead_external_audit_worker(p_action text,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$ select pothead_private.external_audit_worker(p_action,p_payload); $$;
revoke all on function pothead_private.external_audit_quote(uuid),pothead_private.external_audit_worker(text,jsonb),public.pothead_external_audit_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.external_audit_worker(text,jsonb),public.pothead_external_audit_worker(text,jsonb) to service_role;

-- Existing approvals and this observation writer serialize on the order row.
-- A detected review blocks NEW approvals, even when later scans match.
-- Already-submitted refunds must remain recoverable by the existing worker.
create function pothead_private.external_review_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from pothead_private.orders where id=new.order_id for update;
 if exists(select 1 from pothead_private.external_audit_jobs a join pothead_private.payment_holds h on h.id=a.hold_id where h.converted_order_id=new.order_id and a.review_latched) then raise exception 'PH_REFUND_REVIEW';end if;
 return new;
end $$;
revoke all on function pothead_private.external_review_guard() from public,anon,authenticated,service_role;
create trigger external_review_guard before insert on pothead_private.refund_requests for each row execute function pothead_private.external_review_guard();

-- Separate owner-scoped read model; does not expose leases, quotes or secrets.
create function pothead_private.preview_external_reviews(p_drop uuid,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or not exists(select 1 from pothead_private.drops where id=p_drop) or p_offset is null or p_offset not between 0 and 1000000 then raise exception 'PH_INVALID_PAYMENT_FILTER';end if;
 return jsonb_build_object('review_count',(select count(*) from pothead_private.external_audit_jobs a join pothead_private.payment_holds h on h.id=a.hold_id where h.drop_id=p_drop and a.review_latched),'reviews',
 (select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (
 select h.converted_order_id as order_id,a.last_checked_at,o.observed_at,o.stripe_refunded_cents,o.local_refunded_cents,o.issues
 from pothead_private.external_audit_jobs a join pothead_private.payment_holds h on h.id=a.hold_id
 join lateral (select b.observed_at,b.stripe_refunded_cents,b.local_refunded_cents,b.issues from pothead_private.external_audit_observations b where b.hold_id=a.hold_id and b.decision='review' order by b.observed_at desc,b.id limit 1) o on true
 where h.drop_id=p_drop and a.review_latched order by o.observed_at desc,h.id limit 25 offset p_offset
 ) x));
end $$;
create function public.pothead_preview_external_reviews(p_drop uuid,p_offset integer) returns jsonb language sql stable security invoker set search_path='' as $$ select pothead_private.preview_external_reviews(p_drop,p_offset); $$;
revoke all on function pothead_private.preview_external_reviews(uuid,integer),public.pothead_preview_external_reviews(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function pothead_private.preview_external_reviews(uuid,integer),public.pothead_preview_external_reviews(uuid,integer) to authenticated;
commit;
