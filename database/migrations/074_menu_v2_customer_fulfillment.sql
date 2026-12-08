-- PH-051L: owner-controlled customer test fulfillment and proof-bound order status.
begin;
create table pothead_private.menu_v2_customer_fulfillment(
 reservation_id uuid primary key references pothead_private.menu_v2_customer_test_paid(reservation_id),
 state text not null check(state in ('preparing','ready','collected')),
 updated_at timestamptz not null default clock_timestamp()
);
create table pothead_private.menu_v2_customer_fulfillment_events(
 request_id uuid primary key,
 reservation_id uuid not null references pothead_private.menu_v2_customer_test_paid(reservation_id),
 expected_state text not null,next_state text not null,verified boolean not null,
 recorded_at timestamptz not null default clock_timestamp(),
 check((expected_state='confirmed' and next_state='preparing') or (expected_state='preparing' and next_state='ready') or (expected_state='ready' and next_state='collected')),
 check(verified=(next_state='collected'))
);
alter table pothead_private.menu_v2_customer_fulfillment enable row level security;
alter table pothead_private.menu_v2_customer_fulfillment_events enable row level security;
revoke all on pothead_private.menu_v2_customer_fulfillment,pothead_private.menu_v2_customer_fulfillment_events from public,anon,authenticated,service_role;
create function pothead_private.menu_v2_customer_fulfill(p_drop uuid,p_id uuid,p_request uuid,p_expected text,p_next text,p_verified boolean) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;f pothead_private.menu_v2_customer_fulfillment%rowtype;e pothead_private.menu_v2_customer_fulfillment_events%rowtype;current_state text;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_id is null or p_request is null or p_expected is null or p_next is null or p_verified is null or
 not ((p_expected='confirmed' and p_next='preparing') or (p_expected='preparing' and p_next='ready') or (p_expected='ready' and p_next='collected')) or p_verified is distinct from (p_next='collected') then raise exception 'PH_INVALID_V2_FULFILLMENT';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,505074));
 a:=pothead_private.menu_v2_customer_payment_lock(p_id);
 if a.drop_id<>p_drop or a.state<>'consumed' or not exists(select 1 from pothead_private.menu_v2_customer_test_paid pr join pothead_private.menu_v2_customer_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid' where pr.reservation_id=p_id) then raise exception 'PH_V2_PAID_REQUIRED';end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_pickup_details where reservation_id=p_id) then raise exception 'PH_PICKUP_DETAILS_REQUIRED';end if;
 select * into f from pothead_private.menu_v2_customer_fulfillment where reservation_id=p_id;
 current_state:=coalesce(f.state,'confirmed');
 select * into e from pothead_private.menu_v2_customer_fulfillment_events where request_id=p_request;
 if found then
  if (e.reservation_id,e.expected_state,e.next_state,e.verified) is distinct from (p_id,p_expected,p_next,p_verified) then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return jsonb_build_object('id',p_id,'state',current_state,'previewOnly',true,'scope','customer_test');
 end if;
 if current_state<>p_expected then raise exception 'PH_V2_FULFILLMENT_CONFLICT';end if;
 insert into pothead_private.menu_v2_customer_fulfillment(reservation_id,state) values(p_id,p_next)
 on conflict(reservation_id) do update set state=excluded.state,updated_at=clock_timestamp();
 insert into pothead_private.menu_v2_customer_fulfillment_events(request_id,reservation_id,expected_state,next_state,verified) values(p_request,p_id,p_expected,p_next,p_verified);
 return jsonb_build_object('id',p_id,'state',p_next,'previewOnly',true,'scope','customer_test');
end $$;
create function public.pothead_preview_menu_v2_customer_fulfill(p_drop uuid,p_id uuid,p_request uuid,p_expected text,p_next text,p_verified boolean) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_fulfill(p_drop,p_id,p_request,p_expected,p_next,p_verified);$$;
revoke all on function pothead_private.menu_v2_customer_fulfill(uuid,uuid,uuid,text,text,boolean),public.pothead_preview_menu_v2_customer_fulfill(uuid,uuid,uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_fulfill(uuid,uuid,uuid,text,text,boolean),public.pothead_preview_menu_v2_customer_fulfill(uuid,uuid,uuid,text,text,boolean) to authenticated;

-- Minimal paid order projection, not a public lookup by order ID. No phone, vehicle,
-- provider identifiers, proof or kitchen notes returned. Recovery works with creation gates off.
create function pothead_private.menu_v2_customer_tracking_worker(p_session uuid,p_digest text,p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;r jsonb;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 a:=pothead_private.menu_v2_customer_payment_owner(p_session,p_digest,p_id);
 select jsonb_build_object('id',a.id,'dropId',a.drop_id,'state',coalesce(f.state,'confirmed'),'pickupAt',ps.starts_at,'pickupEndsAt',ps.ends_at,'confirmedAt',pr.confirmed_at,'updatedAt',coalesce(f.updated_at,pr.confirmed_at),'subtotalCents',pr.amounts->'subtotalCents','taxCents',pr.amounts->'taxCents','totalCents',pr.amounts->'totalCents','lines',pr.amounts->'lines','previewOnly',true)
 into r from pothead_private.menu_v2_customer_test_paid pr
 join pothead_private.menu_v2_customer_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid'
 join pothead_private.pickup_slots ps on ps.id=a.slot_id and ps.drop_id=a.drop_id
 left join pothead_private.menu_v2_customer_fulfillment f on f.reservation_id=a.id
 where pr.reservation_id=a.id and a.state='consumed';
 return r;
end $$;
create function public.pothead_menu_v2_customer_tracking_worker(p_session uuid,p_digest text,p_id uuid) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_tracking_worker(p_session,p_digest,p_id);$$;
revoke all on function pothead_private.menu_v2_customer_tracking_worker(uuid,text,uuid),public.pothead_menu_v2_customer_tracking_worker(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_tracking_worker(uuid,text,uuid),public.pothead_menu_v2_customer_tracking_worker(uuid,text,uuid) to service_role;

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
  where a.drop_id=p_drop and (p_slot is null or a.slot_id=p_slot)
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


commit;
