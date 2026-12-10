-- PH-050M3: private, isolated prepared-stock reservation rehearsal.
-- No public RPC, no legacy stock changes, no payment conversion or auto-expiry.
begin;
create table pothead_private.menu_v2_stock_plans(
 drop_id uuid not null, revision integer not null,
 budget jsonb not null check(jsonb_typeof(budget)='object'),
 saved_at timestamptz not null default now(),
 primary key(drop_id,revision),
 foreign key(drop_id,revision) references pothead_private.menu_v2_drop_snapshots(drop_id,revision)
);
create table pothead_private.menu_v2_stock_holds(
 id uuid primary key, drop_id uuid not null, revision integer not null,
 slot_id uuid not null references pothead_private.pickup_slots(id),
 demand jsonb not null check(jsonb_typeof(demand)='object'),
 state text not null default 'held' check(state in ('held','released')),
 created_at timestamptz not null default now(), released_at timestamptz,
 check((state='released')=(released_at is not null)),
 foreign key(drop_id,revision) references pothead_private.menu_v2_stock_plans(drop_id,revision)
);
create index menu_v2_active_holds_idx on pothead_private.menu_v2_stock_holds(drop_id,revision) where state='held';
alter table pothead_private.menu_v2_stock_plans enable row level security;
alter table pothead_private.menu_v2_stock_holds enable row level security;
revoke all on table pothead_private.menu_v2_stock_plans,pothead_private.menu_v2_stock_holds from public,anon,authenticated,service_role;

-- Derive all permitted resource keys from the frozen snapshot, not browser data.
-- Prepared ingredient units = 1/16 oz; every other key counts whole units.
create function pothead_private.menu_v2_stock_keys(p_drop uuid,p_revision integer) returns text[]
language plpgsql stable set search_path='' as $$
declare s pothead_private.menu_v2_drop_snapshots%rowtype; keys text[];
begin
 select * into strict s from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop and revision=p_revision;
 select array_agg(key order by key) into keys from (
  select 'potato' as key union all select 'container'
  union all select 'ingredient:'||value from jsonb_array_elements_text(s.selection->'toppings')
  union all select 'drink:'||value from jsonb_array_elements_text(s.selection->'drinks')
  union all select 'side:'||value from jsonb_array_elements_text(s.selection->'sides')
   where s.catalog->('side:'||value)->'payload'->'ingredient'='null'::jsonb
  union all select 'dessert' where s.dessert->'payload'->'allergensVerified'='true'::jsonb
   and pothead_private.menu_v2_int(s.dessert->'payload'->'servings',1,100000)
   and pothead_private.menu_v2_text(s.dessert->'payload'->'dessertName',1,120)
   and pothead_private.menu_v2_text(s.dessert->'payload'->'servingSize',1,100)
 ) k;
 return keys;
end $$;

create function pothead_private.menu_v2_stage_stock(p_drop uuid,p_revision integer,p_budget jsonb) returns jsonb
language plpgsql volatile set search_path='' as $$
declare d pothead_private.drops%rowtype;s pothead_private.menu_v2_drop_snapshots%rowtype;k text;v record; keys text[];plan jsonb;prior jsonb;
begin
 select * into d from pothead_private.drops where id=p_drop for update;
 if not found or d.status<>'draft' then raise exception 'PH_DRAFT_ONLY';end if;
 select * into s from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop order by revision desc limit 1;
 if not found or s.revision is distinct from p_revision then raise exception 'PH_MENU_V2_CONFLICT';end if;
 if jsonb_typeof(p_budget) is distinct from 'object' or octet_length(p_budget::text)>12000 then raise exception 'PH_INVALID_STOCK_PLAN';end if;
 keys:=pothead_private.menu_v2_stock_keys(p_drop,p_revision);
 if not(p_budget ?& keys) or (select count(*) from jsonb_object_keys(p_budget))<>cardinality(keys) then raise exception 'PH_INVALID_STOCK_PLAN';end if;
 for v in select * from jsonb_each(p_budget) loop
  if not pothead_private.menu_v2_int(v.value,0,100000000) then raise exception 'PH_INVALID_STOCK_PLAN';end if;
 end loop;
 if (p_budget->>'potato')::integer>d.capacity_potatoes or
    (p_budget?'dessert' and (p_budget->>'dessert')::integer>(s.dessert->'payload'->>'servings')::integer) then raise exception 'PH_INVALID_STOCK_PLAN';end if;
 -- Per-recipe and slot ceilings derive from the authoritative drop configuration.
 plan:=p_budget;
 for v in select * from jsonb_each(s.selection->'recipes') loop
  plan:=plan||jsonb_build_object('recipe:'||v.key,least(coalesce((v.value#>>'{}')::integer,d.capacity_potatoes),d.capacity_potatoes));
 end loop;
 for v in select id,capacity_potatoes from pothead_private.pickup_slots where drop_id=p_drop loop
  plan:=plan||jsonb_build_object('slot:'||v.id::text,v.capacity_potatoes);
 end loop;
 select budget into prior from pothead_private.menu_v2_stock_plans where drop_id=p_drop and revision=p_revision;
 if found then
  if prior is distinct from plan then raise exception 'PH_STOCK_PLAN_IMMUTABLE';end if;
  return prior;
 end if;
 if exists(select 1 from pothead_private.menu_v2_stock_holds where drop_id=p_drop and state='held') then raise exception 'PH_STOCK_HOLDS_ACTIVE';end if;
 insert into pothead_private.menu_v2_stock_plans(drop_id,revision,budget) values(p_drop,p_revision,plan);
 return plan;
end $$;

-- Trusted internal input ONLY: the future transactional server quote must generate
-- demand from validated modifiers. No exposed endpoint accepts arbitrary demand.
create function pothead_private.menu_v2_hold_stock(p_id uuid,p_drop uuid,p_revision integer,p_slot uuid,p_demand jsonb) returns jsonb
language plpgsql volatile set search_path='' as $$
declare d pothead_private.drops%rowtype;h pothead_private.menu_v2_stock_holds%rowtype;
 plan jsonb;v record;used bigint;qty integer;recipe_count bigint;slot_key text;
begin
 if p_id is null or p_slot is null or p_revision is null or jsonb_typeof(p_demand) is distinct from 'object' or octet_length(p_demand::text)>12000 then raise exception 'PH_INVALID_STOCK_DEMAND';end if;
 -- Every reservation, release and plan creation serializes on this same drop row.
 select * into d from pothead_private.drops where id=p_drop for update;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 select * into h from pothead_private.menu_v2_stock_holds where id=p_id;
 if found then
  if h.drop_id<>p_drop or h.revision<>p_revision or h.slot_id<>p_slot or h.demand is distinct from p_demand then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return to_jsonb(h);
 end if;
 if d.status<>'draft' then raise exception 'PH_DRAFT_ONLY';end if;
 if p_revision is distinct from (select max(revision) from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop) then raise exception 'PH_MENU_V2_CONFLICT';end if;
 select budget into plan from pothead_private.menu_v2_stock_plans where drop_id=p_drop and revision=p_revision;
 if not found then raise exception 'PH_STOCK_PLAN_REQUIRED';end if;
 if exists(select 1 from pothead_private.menu_v2_stock_holds where drop_id=p_drop and revision<>p_revision and state='held') then raise exception 'PH_STOCK_HOLDS_ACTIVE';end if;
 if not exists(select 1 from pothead_private.pickup_slots where id=p_slot and drop_id=p_drop) then raise exception 'PH_INVALID_STOCK_DEMAND';end if;
 if not pothead_private.menu_v2_int(p_demand->'potato',1,4) then raise exception 'PH_INVALID_STOCK_DEMAND';end if;
 qty:=(p_demand->>'potato')::integer;slot_key:='slot:'||p_slot::text;
 if p_demand->slot_key is distinct from to_jsonb(qty) then raise exception 'PH_INVALID_STOCK_DEMAND';end if;
 for v in select * from jsonb_each(p_demand) loop
  if not(plan?v.key) or not pothead_private.menu_v2_int(v.value,1,100000000) or (v.key like 'slot:%' and v.key<>slot_key) then raise exception 'PH_INVALID_STOCK_DEMAND';end if;
 end loop;
 select coalesce(sum((value#>>'{}')::bigint),0) into recipe_count from jsonb_each(p_demand) where key like 'recipe:%';
 if recipe_count<>qty or (p_demand?'dessert' and (p_demand->>'dessert')::integer>qty) then raise exception 'PH_INVALID_STOCK_DEMAND';end if;
 for v in select * from jsonb_each(p_demand) loop
  select coalesce(sum((demand->>v.key)::bigint),0) into used from pothead_private.menu_v2_stock_holds where drop_id=p_drop and revision=p_revision and state='held';
  if used+(v.value#>>'{}')::bigint>(plan->>v.key)::bigint then raise exception 'PH_STOCK_SHORTAGE';end if;
 end loop;
 insert into pothead_private.menu_v2_stock_holds(id,drop_id,revision,slot_id,demand) values(p_id,p_drop,p_revision,p_slot,p_demand) returning * into h;
 return to_jsonb(h);
end $$;

-- Release is idempotent, including an old snapshot. It cannot resurrect a released hold.
-- No automatic time-based release or paid conversion until payment evidence is integrated.
create function pothead_private.menu_v2_release_stock(p_id uuid,p_drop uuid) returns jsonb
language plpgsql volatile set search_path='' as $$
declare h pothead_private.menu_v2_stock_holds%rowtype;
begin
 perform 1 from pothead_private.drops where id=p_drop for update;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 select * into h from pothead_private.menu_v2_stock_holds where id=p_id and drop_id=p_drop;
 if not found then raise exception 'PH_INVALID_STOCK_HOLD';end if;
 if h.state='held' then
  update pothead_private.menu_v2_stock_holds set state='released',released_at=now() where id=p_id returning * into h;
 end if;
 return to_jsonb(h);
end $$;
revoke all on function pothead_private.menu_v2_stock_keys(uuid,integer),pothead_private.menu_v2_stage_stock(uuid,integer,jsonb),pothead_private.menu_v2_hold_stock(uuid,uuid,integer,uuid,jsonb),pothead_private.menu_v2_release_stock(uuid,uuid) from public,anon,authenticated,service_role;
commit;
