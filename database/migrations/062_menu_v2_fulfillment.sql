-- PH-050M3: supervised fictional pickup and monotonic fulfillment.
-- Separate from real orders, customer vehicles, notifications and inventory.
begin;
create table pothead_private.menu_v2_fulfillment(
 reservation_id uuid primary key references pothead_private.menu_v2_paid_rehearsals(reservation_id),
 state text not null check(state in ('preparing','ready','collected')),
 vehicle text not null check(vehicle in ('white_pickup','blue_sedan','black_suv')),
 updated_at timestamptz not null default clock_timestamp()
);
create table pothead_private.menu_v2_fulfillment_events(
 request_id uuid primary key,
 reservation_id uuid not null references pothead_private.menu_v2_paid_rehearsals(reservation_id),
 expected_state text not null check(expected_state in ('confirmed','preparing','ready')),
 next_state text not null check(next_state in ('preparing','ready','collected')),
 vehicle text not null check(vehicle in ('white_pickup','blue_sedan','black_suv')),
 verified boolean not null,
 recorded_at timestamptz not null default clock_timestamp()
);
alter table pothead_private.menu_v2_fulfillment enable row level security;
alter table pothead_private.menu_v2_fulfillment_events enable row level security;
revoke all on pothead_private.menu_v2_fulfillment,pothead_private.menu_v2_fulfillment_events from public,anon,authenticated,service_role;
create function pothead_private.menu_v2_fulfill(p_drop uuid,p_id uuid,p_request uuid,p_expected text,p_next text,p_vehicle text,p_verified boolean) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare f pothead_private.menu_v2_fulfillment%rowtype;e pothead_private.menu_v2_fulfillment_events%rowtype;current_state text;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_id is null or p_request is null or p_expected is null or p_next is null or p_vehicle is null or p_verified is null or
 p_vehicle not in ('white_pickup','blue_sedan','black_suv') or
 not ((p_expected='confirmed' and p_next='preparing') or (p_expected='preparing' and p_next='ready') or (p_expected='ready' and p_next='collected')) or
 p_verified is distinct from (p_next='collected') then raise exception 'PH_INVALID_V2_FULFILLMENT';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,505062));
 perform 1 from pothead_private.drops where id=p_drop for update;
 if not exists(select 1 from pothead_private.menu_v2_paid_rehearsals pr join pothead_private.menu_v2_payment_outcomes po on po.reservation_id=pr.reservation_id and po.outcome='paid' where pr.reservation_id=p_id and pr.drop_id=p_drop) then raise exception 'PH_V2_PAID_REQUIRED';end if;
 select * into f from pothead_private.menu_v2_fulfillment where reservation_id=p_id;
 current_state:=coalesce(f.state,'confirmed');
 select * into e from pothead_private.menu_v2_fulfillment_events where request_id=p_request;
 if found then
  if e.reservation_id<>p_id or e.expected_state<>p_expected or e.next_state<>p_next or e.vehicle<>p_vehicle or e.verified<>p_verified then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return jsonb_build_object('id',p_id,'state',current_state,'vehicle',f.vehicle,'previewOnly',true);
 end if;
 if current_state<>p_expected or (f.reservation_id is not null and f.vehicle<>p_vehicle) then raise exception 'PH_V2_FULFILLMENT_CONFLICT';end if;
 insert into pothead_private.menu_v2_fulfillment(reservation_id,state,vehicle) values(p_id,p_next,p_vehicle)
 on conflict(reservation_id) do update set state=excluded.state,updated_at=clock_timestamp();
 insert into pothead_private.menu_v2_fulfillment_events(request_id,reservation_id,expected_state,next_state,vehicle,verified) values(p_request,p_id,p_expected,p_next,p_vehicle,p_verified);
 return jsonb_build_object('id',p_id,'state',p_next,'vehicle',p_vehicle,'previewOnly',true);
end $$;
create function public.pothead_preview_menu_v2_fulfill(p_drop uuid,p_id uuid,p_request uuid,p_expected text,p_next text,p_vehicle text,p_verified boolean) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_fulfill(p_drop,p_id,p_request,p_expected,p_next,p_vehicle,p_verified);$$;
revoke all on function pothead_private.menu_v2_fulfill(uuid,uuid,uuid,text,text,text,boolean),public.pothead_preview_menu_v2_fulfill(uuid,uuid,uuid,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_fulfill(uuid,uuid,uuid,text,text,text,boolean),public.pothead_preview_menu_v2_fulfill(uuid,uuid,uuid,text,text,text,boolean) to authenticated;
commit;
