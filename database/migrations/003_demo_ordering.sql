-- PH-014 candidate: private, demo-only transaction engine. No hosted application grants.
begin;
create table pothead_private.order_inventory_requirements (
  order_id uuid not null references pothead_private.orders(id) on delete restrict,
  inventory_item_id uuid not null references pothead_private.inventory_items(id) on delete restrict,
  name_snapshot text not null,
  unit_snapshot text not null check (unit_snapshot in ('g','ml','each')),
  quantity_base numeric(18,3) not null check (quantity_base > 0 and quantity_base < 'Infinity'::numeric),
  state text not null default 'allocated' check (state in ('allocated','released','used')),
  primary key(order_id,inventory_item_id)
);
create table pothead_private.order_status_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references pothead_private.orders(id) on delete restrict,
  old_status text,
  new_status text not null,
  actor_user_id uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  check (old_status is null or old_status in ('confirmed','preparing','ready','collected','cancelled')),
  check (new_status in ('confirmed','preparing','ready','collected','cancelled'))
);
create index order_inventory_item_idx on pothead_private.order_inventory_requirements(inventory_item_id,state);
create index order_status_events_order_idx on pothead_private.order_status_events(order_id,id);
alter table pothead_private.order_inventory_requirements enable row level security;
alter table pothead_private.order_status_events enable row level security;
revoke all on pothead_private.order_inventory_requirements,pothead_private.order_status_events from public,anon,authenticated,service_role;
revoke all on all sequences in schema pothead_private from public,anon,authenticated,service_role;

-- All order mutations and future drop-edit operations must take the same drop row
-- lock before reading capacity or changing configuration. Restrict to READ COMMITTED.
-- No public wrapper, elevated function, customer PII or payments in this candidate.
create function pothead_private.place_demo_order(
  p_drop uuid, p_slot uuid, p_key uuid, p_lines jsonb
) returns jsonb language plpgsql volatile security invoker set search_path = ''
as $$
declare
  d pothead_private.drops%rowtype;
  s pothead_private.pickup_slots%rowtype;
  existing pothead_private.orders%rowtype;
  item record;
  x jsonb;
  canonical jsonb;
  fingerprint text;
  qty integer;
  total bigint := 0;
  new_id uuid;
  t timestamptz;
begin
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'PH_ISOLATION_REQUIRED'; end if;
  if p_drop is null or p_slot is null or p_key is null or p_lines is null or jsonb_typeof(p_lines) <> 'array' then raise exception 'PH_INVALID_CART'; end if;
  if jsonb_array_length(p_lines) not between 1 and 4 or pg_column_size(p_lines)>4096 then raise exception 'PH_INVALID_CART'; end if;
  for x in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(x) <> 'object' then raise exception 'PH_INVALID_CART'; end if;
    if (select count(*) from jsonb_object_keys(x))<>3 or not (x ?& array['menu_id','quantity','quoted_price_cents'])
      or jsonb_typeof(x->'menu_id') <> 'string' or (x->>'menu_id') !~ '^[a-z][a-z0-9-]{0,62}$'
      or jsonb_typeof(x->'quantity') <> 'number' or (x->>'quantity') !~ '^[1-4]$'
      or jsonb_typeof(x->'quoted_price_cents') <> 'number' or (x->>'quoted_price_cents') !~ '^(0|[1-9][0-9]{0,9})$'
    then raise exception 'PH_INVALID_CART'; end if;
    if (x->>'quoted_price_cents')::bigint>2147483647 then raise exception 'PH_INVALID_CART'; end if;
  end loop;
  select sum((value->>'quantity')::integer)::integer,
    jsonb_agg(value order by value->>'menu_id')
  into qty,canonical from jsonb_array_elements(p_lines);
  if qty not between 1 and 4 or (select count(distinct value->>'menu_id') from jsonb_array_elements(p_lines))<>jsonb_array_length(p_lines) then raise exception 'PH_INVALID_CART'; end if;
  fingerprint:=encode(sha256(convert_to(jsonb_build_object('drop',p_drop,'slot',p_slot,'lines',canonical)::text,'UTF8')),'hex');
  -- Serialize identical keys globally, even when a conflicting retry selects another drop.
  perform pg_advisory_xact_lock(hashtextextended('pothead-demo:'||p_key::text,0));
  select * into existing from pothead_private.orders where idempotency_key=p_key;
  if found then
    if existing.request_fingerprint<>fingerprint then raise exception 'PH_IDEMPOTENCY_CONFLICT'; end if;
    return jsonb_build_object('order_id',existing.id,'quantity',existing.quantity_potatoes,'subtotal_cents',existing.subtotal_cents,'status',existing.status,'mode','demo');
  end if;
  select * into d from pothead_private.drops where id=p_drop for update;
  if not found then raise exception 'PH_DROP_CLOSED'; end if;
  t:=clock_timestamp();
  if d.status<>'published' or t<d.sales_open_at or t>=d.sales_close_at or not exists(select 1 from pothead_private.locations l where l.id=d.location_id and l.active) then raise exception 'PH_DROP_CLOSED'; end if;
  select * into s from pothead_private.pickup_slots where id=p_slot and drop_id=p_drop;
  if not found then raise exception 'PH_INVALID_SLOT'; end if;
  if s.starts_at<d.pickup_start_at or s.ends_at>d.pickup_end_at or t>=s.starts_at or exists(
    select 1 from pothead_private.pickup_slots other where other.drop_id=p_drop and other.id<>p_slot and other.starts_at<s.ends_at and other.ends_at>s.starts_at
  ) then raise exception 'PH_INVALID_SLOT'; end if;
  if qty+(select coalesce(sum(quantity_potatoes),0) from pothead_private.orders where drop_id=p_drop and status<>'cancelled')>d.capacity_potatoes then raise exception 'PH_CAPACITY_DROP'; end if;
  if qty+(select coalesce(sum(quantity_potatoes),0) from pothead_private.orders where drop_id=p_drop and pickup_slot_id=p_slot and status<>'cancelled')>s.capacity_potatoes then raise exception 'PH_CAPACITY_SLOT'; end if;

  for x in select value from jsonb_array_elements(canonical) loop
    select di.*,m.name, m.active, r.status as recipe_status into item
      from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id
      join pothead_private.recipe_versions r on r.id=di.recipe_version_id and r.menu_item_id=di.menu_item_id
      where di.drop_id=p_drop and di.menu_item_id=x->>'menu_id';
    if not found then raise exception 'PH_ITEM_UNAVAILABLE'; end if;
    if not item.active or item.recipe_status<>'published' or not exists(select 1 from pothead_private.recipe_components rc where rc.recipe_version_id=item.recipe_version_id)
      or exists(select 1 from pothead_private.recipe_components rc join pothead_private.inventory_items i on i.id=rc.inventory_item_id where rc.recipe_version_id=item.recipe_version_id and not i.active) then raise exception 'PH_ITEM_UNAVAILABLE'; end if;
    if item.price_cents<>(x->>'quoted_price_cents')::integer then raise exception 'PH_STALE_PRICE'; end if;
    if (x->>'quantity')::integer+(select coalesce(sum(ol.quantity_potatoes),0) from pothead_private.order_lines ol join pothead_private.orders o on o.id=ol.order_id where ol.drop_id=p_drop and ol.menu_item_id=item.menu_item_id and o.status<>'cancelled')>item.capacity_potatoes then raise exception 'PH_CAPACITY_ITEM'; end if;
    total:=total+item.price_cents::bigint*(x->>'quantity')::integer;
  end loop;
  insert into pothead_private.orders(drop_id,pickup_slot_id,idempotency_key,request_fingerprint,quantity_potatoes,subtotal_cents)
    values(p_drop,p_slot,p_key,fingerprint,qty,total) returning id into new_id;
  insert into pothead_private.order_lines(order_id,drop_id,menu_item_id,recipe_version_id,menu_name_snapshot,unit_price_cents,quantity_potatoes)
    select new_id,p_drop,di.menu_item_id,di.recipe_version_id,m.name,di.price_cents,(x.value->>'quantity')::integer
    from jsonb_array_elements(canonical) x(value)
    join pothead_private.drop_items di on di.drop_id=p_drop and di.menu_item_id=x.value->>'menu_id'
    join pothead_private.menu_items m on m.id=di.menu_item_id;
  insert into pothead_private.order_inventory_requirements(order_id,inventory_item_id,name_snapshot,unit_snapshot,quantity_base)
    select new_id,i.id,i.name,i.base_unit,sum(rc.quantity_base*ol.quantity_potatoes)
      from pothead_private.order_lines ol join pothead_private.recipe_components rc on rc.recipe_version_id=ol.recipe_version_id
      join pothead_private.inventory_items i on i.id=rc.inventory_item_id where ol.order_id=new_id
      group by i.id,i.name,i.base_unit;
  insert into pothead_private.order_status_events(order_id,new_status) values(new_id,'confirmed');
  return jsonb_build_object('order_id',new_id,'quantity',qty,'subtotal_cents',total,'status','confirmed','mode','demo');
end $$;

create function pothead_private.transition_demo_order(p_order uuid,p_target text)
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
revoke all on function pothead_private.place_demo_order(uuid,uuid,uuid,jsonb),pothead_private.transition_demo_order(uuid,text) from public,anon,authenticated,service_role;
commit;
