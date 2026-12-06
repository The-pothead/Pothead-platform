-- PH-031B: private verified observation application; no network or client grants.
begin;
alter table pothead_private.orders drop constraint orders_mode_check;
alter table pothead_private.orders add constraint orders_mode_check check(mode in ('demo','stripe_test'));
alter table pothead_private.payment_holds drop constraint payment_holds_state_check;
alter table pothead_private.payment_holds add constraint payment_holds_state_check check(state in ('held','released','converted'));
alter table pothead_private.payment_holds add column converted_order_id uuid unique references pothead_private.orders(id) on delete restrict;
alter table pothead_private.payment_holds add column payment_intent_id text unique check(payment_intent_id ~ '^pi_[A-Za-z0-9]+$');
alter table pothead_private.payment_holds add constraint payment_conversion_complete check(
 (state='converted' and phase='attached' and converted_order_id is not null and payment_intent_id is not null)
 or (state<>'converted' and converted_order_id is null and payment_intent_id is null));
create table pothead_private.payment_observations(
 event_id text primary key check(length(event_id)<=160 and event_id ~ '^(evt|reconcile)_[A-Za-z0-9_-]+$'),
 hold_id uuid not null references pothead_private.payment_holds(id) on delete restrict,
 session_id text not null check(session_id ~ '^cs_test_[A-Za-z0-9]+$'),
 decision text not null check(decision in ('wait','confirm_once','release_once','already_confirmed','already_released','manual_review')),
 reason text not null,
 observed_at timestamptz not null default clock_timestamp(),
 order_id uuid references pothead_private.orders(id) on delete restrict
);
create index payment_observations_hold_idx on pothead_private.payment_observations(hold_id,observed_at);
create index payment_observations_order_idx on pothead_private.payment_observations(order_id);
alter table pothead_private.payment_observations enable row level security;
revoke all on pothead_private.payment_observations from public,anon,authenticated,service_role;

-- Internal caller must retrieve these allowlisted facts from Stripe using a test
-- secret after signature verification (or a trusted reconciliation poll).
-- The database checks facts but cannot authenticate their provenance itself.
create function pothead_private.apply_test_payment_observation(p_id uuid,p_event text,p_session text,p_facts jsonb) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare h pothead_private.payment_holds%rowtype; ev pothead_private.payment_observations%rowtype; d uuid; decision text:='manual_review'; reason text:='mismatched_facts'; oid uuid; intent text; expected jsonb; current_drop pothead_private.drops%rowtype;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED'; end if;
 if p_id is null or p_event is null or length(p_event)>160 or p_event !~ '^(evt|reconcile)_[A-Za-z0-9_-]+$' or p_session is null or length(p_session)>200 or p_session !~ '^cs_test_[A-Za-z0-9]+$' or p_facts is null or jsonb_typeof(p_facts)<>'object' or pg_column_size(p_facts)>8192 then raise exception 'PH_INVALID_PAYMENT_OBSERVATION'; end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-event:'||p_event,0));
 select * into ev from pothead_private.payment_observations where event_id=p_event;
 if found then
  if ev.hold_id<>p_id or ev.session_id<>p_session then raise exception 'PH_EVENT_CONFLICT'; end if;
  return jsonb_build_object('decision',ev.decision,'reason',ev.reason,'order_id',ev.order_id);
 end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED'; end if;
 select drop_id into d from pothead_private.payment_holds where id=p_id;
 if not found then raise exception 'PH_PAYMENT_REVIEW'; end if;
 select * into current_drop from pothead_private.drops where id=d for update;
 perform pg_advisory_xact_lock(hashtextextended('pothead-stock-ledger',0));
 select * into h from pothead_private.payment_holds where id=p_id for update;
 oid:=h.converted_order_id;
 intent:=p_facts->>'payment_intent';
 expected:=jsonb_build_object('id',p_session,'livemode',false,'mode','payment','currency','usd','amount_subtotal',h.subtotal_cents,'amount_total',h.subtotal_cents,'client_reference_id',h.id::text,'metadata',jsonb_build_object('reservation_id',h.id::text,'environment','pothead-test'),'expires_at',h.expires_epoch,'total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
 if h.phase='attached' and h.session_id=p_session and p_facts @> expected then
  if p_facts @> '{"status":"complete","payment_status":"paid"}'::jsonb and jsonb_typeof(p_facts->'payment_intent')='string' and intent ~ '^pi_[A-Za-z0-9]+$' and length(intent)<=200 then
   if h.state='converted' and h.payment_intent_id=intent then decision:='already_confirmed';reason:='same_payment';
   elsif h.state='held' then
    if exists(select 1 from pothead_private.payment_holds other where other.payment_intent_id=intent and other.id<>h.id) then reason:='intent_already_bound';
    elsif current_drop.status='cancelled' or exists(select 1 from pothead_private.pickup_slots where id=h.slot_id and starts_at<=clock_timestamp()) then reason:='pickup_no_longer_fulfillable';
    elsif not exists(select 1 from pothead_private.stock_control where enabled) then reason:='stock_enforcement_missing';
    else
     -- Transfer the held allocation to the normal order ledger atomically.
     -- Locks remain held; no competing order can take released stock.
     insert into pothead_private.orders(drop_id,pickup_slot_id,idempotency_key,request_fingerprint,mode,quantity_potatoes,subtotal_cents)
     values(h.drop_id,h.slot_id,gen_random_uuid(),h.fingerprint,'stripe_test',h.quantity,h.subtotal_cents) returning id into oid;
     update pothead_private.payment_holds set state='converted',converted_order_id=oid,payment_intent_id=intent where id=h.id;
     insert into pothead_private.order_lines(order_id,drop_id,menu_item_id,recipe_version_id,menu_name_snapshot,unit_price_cents,quantity_potatoes)
     select oid,h.drop_id,menu_id,recipe_version_id,name,unit_cents,quantity from pothead_private.payment_hold_lines where hold_id=h.id;
     insert into pothead_private.order_inventory_requirements(order_id,inventory_item_id,name_snapshot,unit_snapshot,quantity_base)
     select oid,inventory_item_id,name,unit,quantity_base from pothead_private.payment_hold_requirements where hold_id=h.id;
     insert into pothead_private.order_status_events(order_id,new_status) values(oid,'confirmed');
     decision:='confirm_once';reason:='verified_paid';
    end if;
   else reason:='paid_after_release_or_intent_conflict'; end if;
  elsif p_facts @> '{"status":"expired","payment_status":"unpaid"}'::jsonb then
   if h.state='held' then
    update pothead_private.payment_holds set state='released',released_at=clock_timestamp(),release_reason='verified_expired_unpaid' where id=h.id;
    decision:='release_once';reason:='verified_expired_unpaid';
   elsif h.state='released' then decision:='already_released';reason:='already_released';
   else reason:='expiry_after_conversion'; end if;
  elsif p_facts->>'status' in ('open','complete') and p_facts->>'payment_status'='unpaid' and h.state='held' then
   decision:='wait';reason:='not_paid';
  else reason:='contradictory_state';end if;
 end if;
 insert into pothead_private.payment_observations(event_id,hold_id,session_id,decision,reason,order_id) values(p_event,h.id,p_session,decision,reason,oid);
 return jsonb_build_object('decision',decision,'reason',reason,'order_id',oid);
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

create or replace function pothead_private.preview_kitchen(p_drop uuid,p_slot uuid,p_status text,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or not exists(select 1 from pothead_private.drops where id=p_drop) or p_status is null or p_status not in ('all','confirmed','preparing','ready','collected','cancelled') or p_offset is null or p_offset not between 0 and 1000000 then raise exception 'PH_INVALID_KITCHEN_FILTER'; end if;
 if p_slot is not null and not exists(select 1 from pothead_private.pickup_slots where id=p_slot and drop_id=p_drop) then raise exception 'PH_INVALID_KITCHEN_FILTER'; end if;
 with scoped as materialized (
  select o.* from pothead_private.orders o where o.drop_id=p_drop and o.mode in ('demo','stripe_test') and (p_slot is null or o.pickup_slot_id=p_slot)
 ), filtered as materialized (
  select * from scoped where p_status='all' or status=p_status
 ), page as (
  select f.*,s.starts_at,s.ends_at from filtered f join pothead_private.pickup_slots s on s.id=f.pickup_slot_id order by s.starts_at,f.created_at,f.id limit 50 offset p_offset
 ), counts as (
  select status,count(*) as orders,sum(quantity_potatoes) as potatoes from scoped group by status
 ), production as (
  select l.menu_item_id,l.menu_name_snapshot as name,
   sum(l.quantity_potatoes) filter(where o.status='confirmed') as to_prepare,
   sum(l.quantity_potatoes) filter(where o.status='preparing') as preparing,
   sum(l.quantity_potatoes) filter(where o.status='ready') as ready,
   sum(l.quantity_potatoes) filter(where o.status='collected') as collected
  from scoped o join pothead_private.order_lines l on l.order_id=o.id where o.status<>'cancelled'
  group by l.menu_item_id,l.menu_name_snapshot
 ), requirements as (
  select r.inventory_item_id,r.name_snapshot as name,r.unit_snapshot as unit,
  coalesce(sum(r.quantity_base) filter(where r.state='allocated'),0) as allocated,
  coalesce(sum(r.quantity_base) filter(where r.state='used'),0) as planned_used,
  coalesce(sum(r.quantity_base) filter(where r.state='released'),0) as released,
  coalesce(sum(r.quantity_base) filter(where r.state='allocated' and not r.stock_tracked),0) as untracked_allocated
  from scoped o join pothead_private.order_inventory_requirements r on r.order_id=o.id
  group by r.inventory_item_id,r.name_snapshot,r.unit_snapshot
 ), slots as (
  select s.id,s.starts_at,s.ends_at,s.capacity_potatoes,
   coalesce(sum(o.quantity_potatoes) filter(where o.status<>'cancelled'),0) as booked,
   count(o.id) filter(where o.status='confirmed') as confirmed_orders,
   count(o.id) filter(where o.status='preparing') as preparing_orders,
   count(o.id) filter(where o.status='ready') as ready_orders,
   count(o.id) filter(where o.status='collected') as collected_orders,
   count(o.id) filter(where o.status='cancelled') as cancelled_orders
  from pothead_private.pickup_slots s left join scoped o on o.pickup_slot_id=s.id
  where s.drop_id=p_drop and (p_slot is null or s.id=p_slot) group by s.id
 )
 select jsonb_build_object(
 'counts',(select coalesce(jsonb_agg(to_jsonb(c) order by c.status),'[]'::jsonb) from counts c),
 'production',(select coalesce(jsonb_agg(to_jsonb(p) order by p.name),'[]'::jsonb) from production p),
 'requirements',(select coalesce(jsonb_agg(to_jsonb(r) order by r.name,r.unit),'[]'::jsonb) from requirements r),
 'slots',(select coalesce(jsonb_agg(to_jsonb(s) order by s.starts_at),'[]'::jsonb) from slots s),
 'queue_total',(select count(*) from filtered),
 'queue',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'mode',p.mode,'status',p.status,'quantity',p.quantity_potatoes,'starts_at',p.starts_at,'ends_at',p.ends_at,
 'items',(select coalesce(jsonb_agg(jsonb_build_object('name',l.menu_name_snapshot,'quantity',l.quantity_potatoes) order by l.menu_item_id),'[]'::jsonb) from pothead_private.order_lines l where l.order_id=p.id)) order by p.starts_at,p.created_at,p.id),'[]'::jsonb) from page p)
 ) into result;
 return result;
end $$;

revoke all on function pothead_private.apply_test_payment_observation(uuid,text,text,jsonb) from public,anon,authenticated,service_role;
commit;
