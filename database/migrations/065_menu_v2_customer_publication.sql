-- PH-051B: immutable customer publication and dedicated availability ledger.
-- No hosted activation, public RPC, or customer-facing mutation path.
begin;
create table pothead_private.menu_v2_customer_control(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into pothead_private.menu_v2_customer_control(singleton) values(true);
create table pothead_private.menu_v2_customer_publications(
 drop_id uuid primary key references pothead_private.drops(id),
 revision integer not null,
 published_at timestamptz not null default clock_timestamp(),
 closed_at timestamptz,
 unique(drop_id,revision),
 foreign key(drop_id,revision) references pothead_private.menu_v2_stock_plans(drop_id,revision),
 check(closed_at is null or closed_at>=published_at)
);
-- A separate ledger. Neither rehearsal holds nor legacy orders can consume this allocation.
-- Future reservation commands must validate demand and serialize on the parent drop.
create table pothead_private.menu_v2_customer_allocations(
 id uuid primary key,
 session_id uuid not null references pothead_private.menu_v2_customer_sessions(id),
 drop_id uuid not null,
 revision integer not null,
 slot_id uuid not null,
 demand jsonb not null check(jsonb_typeof(demand)='object'),
 state text not null default 'held' check(state in ('held','consumed','released')),
 created_at timestamptz not null default clock_timestamp(),
 foreign key(drop_id,revision) references pothead_private.menu_v2_customer_publications(drop_id,revision),
 foreign key(slot_id,drop_id) references pothead_private.pickup_slots(id,drop_id)
);
create index menu_v2_customer_allocations_drop_idx on pothead_private.menu_v2_customer_allocations(drop_id,revision) where state in ('held','consumed');
alter table pothead_private.menu_v2_customer_control enable row level security;
alter table pothead_private.menu_v2_customer_publications enable row level security;
alter table pothead_private.menu_v2_customer_allocations enable row level security;
revoke all on pothead_private.menu_v2_customer_control,pothead_private.menu_v2_customer_publications,pothead_private.menu_v2_customer_allocations from public,anon,authenticated,service_role;

-- A publication claims an unused draft permanently for V2. Never repurpose a rehearsal.
create function pothead_private.menu_v2_customer_publish(p_drop uuid,p_revision integer) returns jsonb
language plpgsql volatile set search_path='' as $$
declare d pothead_private.drops%rowtype; p pothead_private.menu_v2_customer_publications%rowtype; plan jsonb;
begin
 if not exists(select 1 from pothead_private.menu_v2_customer_control where enabled) then raise exception 'PH_V2_CUSTOMER_DISABLED';end if;
 select * into d from pothead_private.drops where id=p_drop for update;
 if not found or d.status<>'draft' then raise exception 'PH_DRAFT_ONLY';end if;
 select * into p from pothead_private.menu_v2_customer_publications where drop_id=p_drop;
 if found then
  if p.revision is distinct from p_revision or p.closed_at is not null then raise exception 'PH_MENU_V2_CONFLICT';end if;
  return jsonb_build_object('dropId',p.drop_id,'revision',p.revision);
 end if;
 if d.sales_close_at<=clock_timestamp()+interval '35 minutes' or not exists(select 1 from pothead_private.locations where id=d.location_id and active) then raise exception 'PH_INVALID_SCHEDULE';end if;
 if exists(select 1 from pothead_private.menu_v2_stock_holds where drop_id=p_drop) or exists(select 1 from pothead_private.payment_holds where drop_id=p_drop) or exists(select 1 from pothead_private.orders where drop_id=p_drop) then raise exception 'PH_V2_DROP_ALREADY_USED';end if;
 if p_revision is distinct from (select max(revision) from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop) then raise exception 'PH_MENU_V2_CONFLICT';end if;
 select budget into plan from pothead_private.menu_v2_stock_plans where drop_id=p_drop and revision=p_revision;
 if not found or coalesce((plan->>'potato')::integer,0)<1 then raise exception 'PH_STOCK_PLAN_REQUIRED';end if;
 if not exists(select 1 from pothead_private.pickup_slots s where s.drop_id=p_drop and coalesce((plan->>('slot:'||s.id::text))::integer,0)>0 and s.starts_at>clock_timestamp()+interval '35 minutes') then raise exception 'PH_SLOT_CAPACITY';end if;
 insert into pothead_private.menu_v2_customer_publications(drop_id,revision) values(p_drop,p_revision) returning * into p;
 return jsonb_build_object('dropId',p.drop_id,'revision',p.revision);
end $$;

-- Close is idempotent and available even with new customer activity disabled.
create function pothead_private.menu_v2_customer_close(p_drop uuid) returns boolean
language plpgsql volatile set search_path='' as $$
begin
 perform 1 from pothead_private.drops where id=p_drop for update;
 update pothead_private.menu_v2_customer_publications set closed_at=coalesce(closed_at,clock_timestamp()) where drop_id=p_drop;
 return found;
end $$;

-- Fence mixed-mode writes under the same drop lock. A closed publication is still dedicated.
create function pothead_private.menu_v2_customer_exclusive_drop() returns trigger
language plpgsql volatile security definer set search_path='' as $$
begin
 perform 1 from pothead_private.drops where id=new.drop_id for update;
 if exists(select 1 from pothead_private.menu_v2_customer_publications where drop_id=new.drop_id) then raise exception 'PH_V2_CUSTOMER_DROP';end if;
 return new;
end $$;
create trigger menu_v2_customer_fence_rehearsal before insert on pothead_private.menu_v2_stock_holds for each row execute function pothead_private.menu_v2_customer_exclusive_drop();
create trigger menu_v2_customer_fence_legacy_hold before insert on pothead_private.payment_holds for each row execute function pothead_private.menu_v2_customer_exclusive_drop();
create trigger menu_v2_customer_fence_legacy_order before insert on pothead_private.orders for each row execute function pothead_private.menu_v2_customer_exclusive_drop();
create trigger menu_v2_customer_fence_snapshot before insert on pothead_private.menu_v2_drop_snapshots for each row execute function pothead_private.menu_v2_customer_exclusive_drop();
create function pothead_private.menu_v2_customer_freeze_drop() returns trigger
language plpgsql volatile security definer set search_path='' as $$
begin
 if exists(select 1 from pothead_private.menu_v2_customer_publications where drop_id=old.id) and
  (new.status is distinct from old.status or new.capacity_potatoes is distinct from old.capacity_potatoes or new.location_id is distinct from old.location_id or new.sales_open_at is distinct from old.sales_open_at or new.sales_close_at is distinct from old.sales_close_at or new.pickup_start_at is distinct from old.pickup_start_at or new.pickup_end_at is distinct from old.pickup_end_at or new.pickup_interval_minutes is distinct from old.pickup_interval_minutes) then raise exception 'PH_V2_CUSTOMER_DROP';end if;
 return new;
end $$;
create trigger menu_v2_customer_freeze_drop before update on pothead_private.drops for each row execute function pothead_private.menu_v2_customer_freeze_drop();

-- Trusted server projection only. The raw frozen catalog/budget never goes to browsers.
-- Remaining prepared stock includes held AND consumed allocations, not released ones.
create function pothead_private.menu_v2_customer_availability(p_drop uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare d pothead_private.drops%rowtype; p pothead_private.menu_v2_customer_publications%rowtype; s pothead_private.menu_v2_drop_snapshots%rowtype; plan jsonb; remaining jsonb; slots jsonb; n timestamptz:=statement_timestamp();
begin
 if not exists(select 1 from pothead_private.menu_v2_customer_control where enabled) then return null;end if;
 select * into p from pothead_private.menu_v2_customer_publications where drop_id=p_drop and closed_at is null;
 if not found then return null;end if;
 select * into d from pothead_private.drops where id=p_drop and status='draft' and sales_open_at<=n and sales_close_at>n+interval '35 minutes';
 if not found or not exists(select 1 from pothead_private.locations where id=d.location_id and active) then return null;end if;
 select * into strict s from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop and revision=p.revision;
 select budget into strict plan from pothead_private.menu_v2_stock_plans where drop_id=p_drop and revision=p.revision;
 select jsonb_object_agg(b.key,greatest(0,(b.value#>>'{}')::bigint-coalesce((select sum((a.demand->>b.key)::bigint) from pothead_private.menu_v2_customer_allocations a where a.drop_id=p_drop and a.revision=p.revision and a.state in ('held','consumed')),0))) into remaining from jsonb_each(plan) b;
 select coalesce(jsonb_agg(jsonb_build_object('id',ps.id,'startsAt',ps.starts_at,'endsAt',ps.ends_at,'remaining',least((remaining->>'potato')::bigint,(remaining->>('slot:'||ps.id::text))::bigint)) order by ps.starts_at,ps.id),'[]'::jsonb) into slots from pothead_private.pickup_slots ps where ps.drop_id=p_drop and ps.starts_at>n+interval '35 minutes' and remaining?('slot:'||ps.id::text);
 return jsonb_build_object('drop',jsonb_build_object('id',d.id,'label',d.label,'capacity',d.capacity_potatoes),'saved',jsonb_build_object('drop_id',s.drop_id,'revision',s.revision,'selection',s.selection,'catalog',s.catalog,'dessert',s.dessert),'remaining',remaining,'slots',slots,'salesCloseAt',d.sales_close_at);
end $$;
revoke all on function pothead_private.menu_v2_customer_publish(uuid,integer),pothead_private.menu_v2_customer_close(uuid),pothead_private.menu_v2_customer_exclusive_drop(),pothead_private.menu_v2_customer_freeze_drop(),pothead_private.menu_v2_customer_availability(uuid) from public,anon,authenticated,service_role;
commit;
