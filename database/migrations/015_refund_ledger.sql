-- PH-032A: private test refund ledger; no Stripe network or client grants.
begin;
create table pothead_private.refund_requests(
 id uuid primary key,
 order_id uuid not null references pothead_private.orders(id) on delete restrict,
 amount_cents bigint not null check(amount_cents between 1 and 4000000),
 cancel_order boolean not null,
 reason text not null check(length(trim(reason)) between 1 and 200),
 approved_by uuid not null references auth.users(id) on delete restrict,
 state text not null default 'requested' check(state in ('requested','submitting','pending','requires_action','succeeded','failed','canceled','review')),
 stripe_refund_id text unique check(length(stripe_refund_id)<=200 and stripe_refund_id ~ '^re_[A-Za-z0-9]+$'),
 first_submit_epoch bigint,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 check(state='requested' or first_submit_epoch is not null),
 check(state not in ('pending','requires_action','succeeded','failed','canceled') or stripe_refund_id is not null)
);
create index refund_order_idx on pothead_private.refund_requests(order_id,created_at);
create index refund_actor_idx on pothead_private.refund_requests(approved_by);
create unique index refund_one_open_idx on pothead_private.refund_requests(order_id) where state not in ('succeeded','failed','canceled');
create table pothead_private.refund_observations(
 event_id text primary key check(length(event_id)<=160 and event_id ~ '^(evt|reconcile)_[A-Za-z0-9_-]+$'),
 request_id uuid not null references pothead_private.refund_requests(id) on delete restrict,
 stripe_refund_id text not null check(length(stripe_refund_id)<=200 and stripe_refund_id ~ '^re_[A-Za-z0-9]+$'),
 outcome text not null check(outcome in ('pending','requires_action','succeeded','failed','canceled','manual_review','already_applied')),
 observed_at timestamptz not null default clock_timestamp()
);
create index refund_observation_request_idx on pothead_private.refund_observations(request_id,observed_at);
alter table pothead_private.refund_requests enable row level security;
alter table pothead_private.refund_observations enable row level security;
revoke all on pothead_private.refund_requests,pothead_private.refund_observations from public,anon,authenticated,service_role;
create function pothead_private.refund_quote(p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('requestId',r.id,'orderId',r.order_id,'paymentIntent',h.payment_intent_id,'amountCents',r.amount_cents,'currency','usd','cancelOrder',r.cancel_order,'state',r.state,'refundId',r.stripe_refund_id,'firstSubmitEpoch',r.first_submit_epoch)
 from pothead_private.refund_requests r join pothead_private.payment_holds h on h.converted_order_id=r.order_id where r.id=p_id;
$$;
-- Explicit owner approval; no authenticated grants until a dedicated UI/bridge.
create function pothead_private.approve_test_refund(p_id uuid,p_order uuid,p_amount bigint,p_cancel boolean,p_reason text) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare o pothead_private.orders%rowtype;r pothead_private.refund_requests%rowtype;d uuid;remaining bigint;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 perform pothead_private.preview_require_owner();
 if p_id is null or p_order is null or p_amount is null or p_amount not between 1 and 4000000 or p_cancel is null or p_reason is null or length(trim(p_reason)) not between 1 and 200 then raise exception 'PH_INVALID_REFUND';end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-refund:'||p_id::text,0));
 select drop_id into d from pothead_private.orders where id=p_order;
 if not found then raise exception 'PH_INVALID_REFUND';end if;
 perform 1 from pothead_private.drops where id=d for update;
 perform pothead_private.preview_require_owner();
 select * into o from pothead_private.orders where id=p_order for update;
 select * into r from pothead_private.refund_requests where id=p_id;
 if found then
  if (r.order_id,r.amount_cents,r.cancel_order,r.reason) is distinct from (p_order,p_amount,p_cancel,trim(p_reason)) then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return pothead_private.refund_quote(p_id);
 end if;
 if o.mode<>'stripe_test' or o.status='cancelled' or not exists(select 1 from pothead_private.payment_holds where converted_order_id=o.id and state='converted') then raise exception 'PH_INVALID_REFUND';end if;
 if exists(select 1 from pothead_private.refund_requests where order_id=o.id and state not in ('succeeded','failed','canceled')) or exists(select 1 from pothead_private.refund_observations x join pothead_private.refund_requests prior_refund on prior_refund.id=x.request_id where prior_refund.order_id=o.id and x.outcome='manual_review') then raise exception 'PH_REFUND_REVIEW';end if;
 select o.subtotal_cents-coalesce(sum(amount_cents) filter(where state='succeeded'),0) into remaining from pothead_private.refund_requests where order_id=o.id;
 if p_amount>remaining or (p_cancel and (o.status<>'confirmed' or p_amount<>remaining)) then raise exception 'PH_INVALID_REFUND';end if;
 -- Provisional policy: full remaining refund for an unstarted order must cancel,
 -- avoiding free fulfillment from a mistakenly selected goodwill refund.
 if o.status='confirmed' and p_amount=remaining and not p_cancel then raise exception 'PH_INVALID_REFUND';end if;
 insert into pothead_private.refund_requests(id,order_id,amount_cents,cancel_order,reason,approved_by) values(p_id,o.id,p_amount,p_cancel,trim(p_reason),auth.uid());
 return pothead_private.refund_quote(p_id);
end $$;
create function pothead_private.begin_test_refund(p_id uuid) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare r pothead_private.refund_requests%rowtype;t bigint:=floor(extract(epoch from clock_timestamp()))::bigint;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 select * into r from pothead_private.refund_requests where id=p_id for update;
 if not found or r.state not in ('requested','submitting') or r.stripe_refund_id is not null then raise exception 'PH_REFUND_REVIEW';end if;
 if r.first_submit_epoch is not null and t-r.first_submit_epoch>=72000 then
  update pothead_private.refund_requests set state='review',updated_at=clock_timestamp() where id=p_id;
  return pothead_private.refund_quote(p_id);
 end if;
 update pothead_private.refund_requests set state='submitting',first_submit_epoch=coalesce(first_submit_epoch,t),updated_at=clock_timestamp() where id=p_id;
 return pothead_private.refund_quote(p_id);
end $$;
-- Facts must be retrieved from Stripe with a verified sandbox credential by
-- the trusted worker. No user-facing RPC can supply these facts.
create function pothead_private.apply_test_refund(p_id uuid,p_event text,p_facts jsonb) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare r pothead_private.refund_requests%rowtype;ev pothead_private.refund_observations%rowtype;o pothead_private.orders%rowtype;h pothead_private.payment_holds%rowtype;d uuid;oid uuid;rid text;st text;outcome text:='manual_review';expected jsonb;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED';end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 if p_id is null or p_event is null or length(p_event)>160 or p_event !~ '^(evt|reconcile)_[A-Za-z0-9_-]+$' or p_facts is null or jsonb_typeof(p_facts)<>'object' or pg_column_size(p_facts)>8192 then raise exception 'PH_INVALID_REFUND';end if;
 rid:=p_facts->>'id';st:=p_facts->>'status';
 if rid is null or length(rid)>200 or rid !~ '^re_[A-Za-z0-9]+$' then raise exception 'PH_INVALID_REFUND';end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-refund-event:'||p_event,0));
 select * into ev from pothead_private.refund_observations where event_id=p_event;
 if found then
  if ev.request_id<>p_id or ev.stripe_refund_id<>rid then raise exception 'PH_EVENT_CONFLICT';end if;
  return jsonb_build_object('outcome',ev.outcome);
 end if;
 select order_id into oid from pothead_private.refund_requests where id=p_id;
 if not found then raise exception 'PH_REFUND_REVIEW';end if;
 select drop_id into d from pothead_private.orders where id=oid;
 perform 1 from pothead_private.drops where id=d for update;
 perform pg_advisory_xact_lock(hashtextextended('pothead-stock-ledger',0));
 select * into o from pothead_private.orders where id=oid for update;
 select * into r from pothead_private.refund_requests where id=p_id for update;
 select * into h from pothead_private.payment_holds where converted_order_id=oid;
 expected:=jsonb_build_object('object','refund','id',rid,'amount',r.amount_cents,'currency','usd','payment_intent',h.payment_intent_id,'metadata',jsonb_build_object('refund_request_id',r.id::text,'environment','pothead-test'));
 if r.first_submit_epoch is not null and p_facts @> expected and not (p_facts @> '{"livemode":true}'::jsonb) and (r.stripe_refund_id is null or r.stripe_refund_id=rid) and not exists(select 1 from pothead_private.refund_requests other where other.stripe_refund_id=rid and other.id<>r.id) and st in ('pending','requires_action','succeeded','failed','canceled') then
  if r.state in ('succeeded','failed','canceled') then
   if r.state=st then outcome:='already_applied';end if;
  elsif st='succeeded' and r.cancel_order and o.status<>'confirmed' then null;
  else
   update pothead_private.refund_requests set state=st,stripe_refund_id=rid,updated_at=clock_timestamp() where id=p_id;
   outcome:=st;
   if st='succeeded' and r.cancel_order then
    update pothead_private.order_inventory_requirements set state='released' where order_id=o.id and state='allocated';
    update pothead_private.orders set status='cancelled' where id=o.id;
    insert into pothead_private.order_status_events(order_id,old_status,new_status,actor_user_id) values(o.id,'confirmed','cancelled',r.approved_by);
   end if;
  end if;
 end if;
 -- Preserve terminal outcomes on contradictory observations; block future
 -- approvals until reviewed. Never treat a failed network call as a refund failure.
 if outcome='manual_review' and r.first_submit_epoch is not null and r.state not in ('succeeded','failed','canceled') then update pothead_private.refund_requests set state='review',updated_at=clock_timestamp() where id=p_id;end if;
 insert into pothead_private.refund_observations(event_id,request_id,stripe_refund_id,outcome) values(p_event,p_id,rid,outcome);
 return jsonb_build_object('outcome',outcome);
end $$;
create or replace function pothead_private.transition_demo_order(p_order uuid,p_target text)
returns jsonb language plpgsql volatile security invoker set search_path = ''
as $$
declare
  o pothead_private.orders%rowtype;
  drop_ref uuid;
begin
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'PH_ISOLATION_REQUIRED'; end if;
  if not pothead_private.owner_session() then raise exception 'PH_OWNER_REQUIRED'; end if;
  select drop_id into drop_ref from pothead_private.orders where id=p_order;
  if not found then raise exception 'PH_ORDER_NOT_FOUND'; end if;
  perform 1 from pothead_private.drops where id=drop_ref for update;
  -- Recheck after the lock, before writing.
  if not pothead_private.owner_session() then raise exception 'PH_OWNER_REQUIRED'; end if;
  select * into o from pothead_private.orders where id=p_order for update;
  if not found then raise exception 'PH_ORDER_NOT_FOUND'; end if;
  if p_target is null or p_target not in ('confirmed','preparing','ready','collected','cancelled') then raise exception 'PH_INVALID_TRANSITION'; end if;
  if o.mode='stripe_test' and p_target='cancelled' then raise exception 'PH_REFUND_REQUIRED'; end if;
  if p_target='preparing' and exists(select 1 from pothead_private.refund_requests where order_id=o.id and cancel_order and state not in ('failed','canceled','succeeded')) then raise exception 'PH_CANCELLATION_PENDING'; end if;
  if o.status=p_target then return jsonb_build_object('order_id',o.id,'status',o.status); end if;
  if not ((o.status='confirmed' and p_target in ('preparing','cancelled')) or (o.status='preparing' and p_target='ready') or (o.status='ready' and p_target='collected')) then raise exception 'PH_INVALID_TRANSITION'; end if;
  -- Conservative candidate policy: only unstarted orders can release capacity;
  -- food waste and later cancellations need owner policy and PH-022 ledger.
  if p_target='cancelled' then
    update pothead_private.order_inventory_requirements set state='released' where order_id=o.id and state='allocated';
  elsif p_target='preparing' then
    update pothead_private.order_inventory_requirements set state='used' where order_id=o.id and state='allocated';
  end if;
  update pothead_private.orders set status=p_target where id=o.id;
  insert into pothead_private.order_status_events(order_id,old_status,new_status,actor_user_id) values(o.id,o.status,p_target,auth.uid());
  return jsonb_build_object('order_id',o.id,'status',p_target);
end $$;


revoke all on function pothead_private.refund_quote(uuid),pothead_private.approve_test_refund(uuid,uuid,bigint,boolean,text),pothead_private.begin_test_refund(uuid),pothead_private.apply_test_refund(uuid,text,jsonb) from public,anon,authenticated,service_role;
commit;
