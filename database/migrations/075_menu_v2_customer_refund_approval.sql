-- PH-051M1: explicit owner-approved FULL test refund/cancellation intent.
-- No Stripe requests in this migration. Preserve original payment and consumed capacity.
begin;
alter table pothead_private.menu_v2_customer_control add column refund_enabled boolean not null default false;
create table pothead_private.menu_v2_customer_refunds(
 reservation_id uuid primary key references pothead_private.menu_v2_customer_test_paid(reservation_id),
 request_id uuid not null unique,
 amount_cents bigint not null check(amount_cents between 50 and 99999999),
 reason text not null check(char_length(reason) between 1 and 200 and reason=btrim(reason) and reason !~ '[[:cntrl:]]'),
 state text not null default 'approved' check(state in ('approved','creating','attached','succeeded','review')),
 stripe_refund_id text unique check(stripe_refund_id ~ '^re_[A-Za-z0-9]+$' and length(stripe_refund_id)<=200),
 approved_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 check(state not in ('attached','succeeded') or stripe_refund_id is not null),
 check(state not in ('approved','creating') or stripe_refund_id is null)
);
alter table pothead_private.menu_v2_customer_refunds enable row level security;
revoke all on pothead_private.menu_v2_customer_refunds from public,anon,authenticated,service_role;
-- Any refund approval fences fulfillment on the same reservation/drop lock.
-- Keep consumed stock allocated, including on successful refund; do not assume that
-- previously prepared ingredients can be reused or that a pickup slot should reopen.
create function pothead_private.menu_v2_customer_refund_fence() returns trigger
language plpgsql volatile security definer set search_path='' as $$
begin
 perform pothead_private.menu_v2_customer_payment_lock(new.reservation_id);
 if exists(select 1 from pothead_private.menu_v2_customer_refunds where reservation_id=new.reservation_id) then raise exception 'PH_CUSTOMER_REFUND_PENDING';end if;
 return new;
end $$;
create trigger menu_v2_customer_refund_fence before insert or update on pothead_private.menu_v2_customer_fulfillment for each row execute function pothead_private.menu_v2_customer_refund_fence();
revoke all on function pothead_private.menu_v2_customer_refund_fence() from public,anon,authenticated,service_role;

create function pothead_private.menu_v2_customer_refund_owner(p_action text,p_drop uuid,p_id uuid,p_request uuid,p_reason text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;f pothead_private.menu_v2_customer_refunds%rowtype;total bigint;fulfillment text;gate boolean;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_id is null or p_action is null or p_action not in ('read','approve') or (p_action='read' and (p_request is not null or p_reason is not null)) or (p_action='approve' and (p_request is null or p_reason is null or char_length(p_reason) not between 1 and 200 or p_reason<>btrim(p_reason) or p_reason ~ '[[:cntrl:]]')) then raise exception 'PH_INVALID_CUSTOMER_REFUND';end if;
 if p_action='approve' then perform pg_advisory_xact_lock(hashtextextended(p_request::text,505075));end if;
 a:=pothead_private.menu_v2_customer_payment_lock(p_id);
 if a.drop_id<>p_drop or a.state<>'consumed' then raise exception 'PH_V2_PAID_REQUIRED';end if;
 select (pr.amounts->>'totalCents')::bigint into total from pothead_private.menu_v2_customer_test_paid pr join pothead_private.menu_v2_customer_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid' where pr.reservation_id=p_id;
 if not found or total not between 50 and 99999999 then raise exception 'PH_V2_PAID_REQUIRED';end if;
 select * into f from pothead_private.menu_v2_customer_refunds where reservation_id=p_id;
 select state into fulfillment from pothead_private.menu_v2_customer_fulfillment where reservation_id=p_id;
 select refund_enabled into gate from pothead_private.menu_v2_customer_control where singleton;
 if p_action='approve' then
  if f.reservation_id is not null then
   if f.request_id<>p_request or f.reason<>p_reason then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  else
   if not coalesce(gate,false) then raise exception 'PH_CUSTOMER_REFUND_DISABLED';end if;
   if fulfillment is not null then raise exception 'PH_CUSTOMER_REFUND_REVIEW_REQUIRED';end if;
   if exists(select 1 from pothead_private.menu_v2_customer_refunds where request_id=p_request) then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
   insert into pothead_private.menu_v2_customer_refunds(reservation_id,request_id,amount_cents,reason) values(p_id,p_request,total,p_reason) returning * into f;
  end if;
 end if;
 return jsonb_build_object('id',p_id,'dropId',p_drop,'state',coalesce(f.state,'none'),'amountCents',total,'eligible',f.reservation_id is null and fulfillment is null and coalesce(gate,false),'previewOnly',true);
end $$;
create function public.pothead_preview_menu_v2_customer_refund(p_action text,p_drop uuid,p_id uuid,p_request uuid,p_reason text) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_refund_owner(p_action,p_drop,p_id,p_request,p_reason);$$;
revoke all on function pothead_private.menu_v2_customer_refund_owner(text,uuid,uuid,uuid,text),public.pothead_preview_menu_v2_customer_refund(text,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_refund_owner(text,uuid,uuid,uuid,text),public.pothead_preview_menu_v2_customer_refund(text,uuid,uuid,uuid,text) to authenticated;

-- Refund approval immediately removes the order from active preparation, not gross financial history.
create or replace function pothead_private.menu_v2_customer_kitchen_queue(p_drop uuid,p_slot uuid,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;d pothead_private.drops%rowtype;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_offset is null or p_offset<0 or p_offset>10000 or p_offset%20<>0 then raise exception 'PH_INVALID_V2_KITCHEN';end if;
 select * into d from pothead_private.drops where id=p_drop;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 if p_slot is not null and not exists(select 1 from pothead_private.pickup_slots where id=p_slot and drop_id=p_drop) then raise exception 'PH_INVALID_V2_KITCHEN';end if;
 -- Each paid outcome appears exactly once. Pending or expired reservations
 -- never enter the queue. Prep totals cover the full scope, not just the page.
 with paid as materialized (
  select pr.reservation_id as id,a.revision,a.slot_id,pr.kitchen,pr.confirmed_at,ps.starts_at,ps.ends_at,a.demand,jsonb_build_object('name',pd.pickup_name,'color',pd.vehicle_color,'make',pd.vehicle_make,'model',pd.vehicle_model) as pickup,coalesce(cf.state,'confirmed') as fulfillment_state
  from pothead_private.menu_v2_customer_test_paid pr
  join pothead_private.menu_v2_customer_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid'
  join pothead_private.menu_v2_customer_allocations a on a.id=pr.reservation_id and a.state='consumed'
  left join pothead_private.menu_v2_customer_pickup_details pd on pd.reservation_id=a.id
  left join pothead_private.menu_v2_customer_fulfillment cf on cf.reservation_id=a.id
  join pothead_private.pickup_slots ps on ps.id=a.slot_id and ps.drop_id=a.drop_id
  where a.drop_id=p_drop and (p_slot is null or a.slot_id=p_slot) and not exists(select 1 from pothead_private.menu_v2_customer_refunds rf where rf.reservation_id=a.id)
 ), resources as (
  select p.revision,v.key,sum((v.value#>>'{}')::bigint) as quantity
  from paid p cross join lateral jsonb_each(p.demand) v
  where v.key not like 'slot:%' and v.key not like 'recipe:%'
  group by p.revision,v.key
 ), totals as (
  select r.revision,r.key,r.quantity,
   case when r.key like 'ingredient:%' then 'sixteenths_oz' else 'count' end as unit,
   case when r.key='potato' then 'Jumbo potatoes' when r.key='container' then 'Separate topping containers'
    when r.key='dessert' then s.dessert->'payload'->>'dessertName'
    when r.key like 'ingredient:%' then s.catalog->('topping:'||split_part(r.key,':',2))->'payload'->>'label'
    else s.catalog->r.key->'payload'->>'label' end as label
  from resources r join pothead_private.menu_v2_drop_snapshots s on s.drop_id=p_drop and s.revision=r.revision
 ), page as (
  select id,revision,slot_id,kitchen,confirmed_at,starts_at,ends_at,pickup,fulfillment_state from paid order by starts_at,confirmed_at,id limit 20 offset p_offset
 )
 select jsonb_build_object('drop',p_drop,'slot',p_slot,'offset',p_offset,'previewOnly',true,'scope','customer_test','queueTotal',(select count(*) from paid),
 'potatoes',(select coalesce(sum((demand->>'potato')::bigint),0) from paid),
 'queue',(select coalesce(jsonb_agg(to_jsonb(page) order by starts_at,confirmed_at,id),'[]'::jsonb) from page),
 'requirements',(select coalesce(jsonb_agg(to_jsonb(totals) order by revision,key),'[]'::jsonb) from totals),
 'slots',(select coalesce(jsonb_agg(jsonb_build_object('id',ps.id,'starts_at',ps.starts_at,'ends_at',ps.ends_at,'paidOrders',(select count(*) from paid where slot_id=ps.id),'paidPotatoes',(select coalesce(sum((demand->>'potato')::bigint),0) from paid where slot_id=ps.id)) order by ps.starts_at),'[]'::jsonb) from pothead_private.pickup_slots ps where ps.drop_id=p_drop and (p_slot is null or ps.id=p_slot)))
 into result;
 return result;
end $$;


create or replace function pothead_private.menu_v2_customer_tracking_worker(p_session uuid,p_digest text,p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;r jsonb;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 a:=pothead_private.menu_v2_customer_payment_owner(p_session,p_digest,p_id);
 select jsonb_build_object('id',a.id,'dropId',a.drop_id,'state',coalesce(f.state,'confirmed'),'refundState',coalesce(rf.state,'none'),'pickupAt',ps.starts_at,'pickupEndsAt',ps.ends_at,'confirmedAt',pr.confirmed_at,'updatedAt',greatest(coalesce(f.updated_at,pr.confirmed_at),coalesce(rf.updated_at,pr.confirmed_at)),'subtotalCents',pr.amounts->'subtotalCents','taxCents',pr.amounts->'taxCents','totalCents',pr.amounts->'totalCents','lines',pr.amounts->'lines','previewOnly',true)
 into r from pothead_private.menu_v2_customer_test_paid pr
 join pothead_private.menu_v2_customer_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid'
 join pothead_private.pickup_slots ps on ps.id=a.slot_id and ps.drop_id=a.drop_id
 left join pothead_private.menu_v2_customer_fulfillment f on f.reservation_id=a.id
 left join pothead_private.menu_v2_customer_refunds rf on rf.reservation_id=a.id
 where pr.reservation_id=a.id and a.state='consumed';
 return r;
end $$;

commit;
