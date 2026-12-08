-- PH-031A: dormant, private reservation primitives. No public payment endpoint.
begin;
create table pothead_private.payment_holds(
 id uuid primary key,
 drop_id uuid not null references pothead_private.drops(id) on delete restrict,
 slot_id uuid not null,
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 quantity integer not null check(quantity between 1 and 4),
 subtotal_cents bigint not null check(subtotal_cents between 50 and 4000000),
 created_epoch bigint not null,
 expires_epoch bigint not null check(expires_epoch=created_epoch+2100),
 state text not null default 'held' check(state in ('held','released')),
 phase text not null default 'unstarted' check(phase in ('unstarted','creating','attached')),
 session_id text unique check(session_id ~ '^cs_test_[A-Za-z0-9]+$'),
 released_at timestamptz,
 release_reason text check(release_reason in ('never_sent','verified_expired_unpaid')),
 check((phase='attached')=(session_id is not null)),
 check((state='released')=(released_at is not null and release_reason is not null)),
 check(state='released' or (released_at is null and release_reason is null)),
 foreign key(slot_id,drop_id) references pothead_private.pickup_slots(id,drop_id) on delete restrict,
 unique(id,drop_id)
);
create index payment_holds_drop_idx on pothead_private.payment_holds(drop_id,slot_id,state);
create index payment_holds_slot_idx on pothead_private.payment_holds(slot_id,drop_id);
create index payment_holds_expiry_idx on pothead_private.payment_holds(state,expires_epoch);
create table pothead_private.payment_hold_lines(
 hold_id uuid not null,drop_id uuid not null,menu_id text not null,recipe_version_id uuid not null,
 name text not null,quantity integer not null check(quantity between 1 and 4),unit_cents integer not null check(unit_cents between 1 and 1000000),
 primary key(hold_id,menu_id),
 foreign key(hold_id,drop_id) references pothead_private.payment_holds(id,drop_id) on delete restrict,
 foreign key(drop_id,menu_id,recipe_version_id) references pothead_private.drop_items(drop_id,menu_item_id,recipe_version_id) on delete restrict
);
create index payment_hold_lines_drop_idx on pothead_private.payment_hold_lines(drop_id,menu_id,recipe_version_id);
create table pothead_private.payment_hold_requirements(
 hold_id uuid not null references pothead_private.payment_holds(id) on delete restrict,
 inventory_item_id uuid not null references pothead_private.inventory_items(id) on delete restrict,
 name text not null,unit text not null check(unit in ('g','ml','each')),quantity_base numeric(18,3) not null check(quantity_base>0 and quantity_base<=1000000000000),
 primary key(hold_id,inventory_item_id)
);
create index payment_hold_requirements_item_idx on pothead_private.payment_hold_requirements(inventory_item_id,hold_id);
alter table pothead_private.payment_holds enable row level security;
alter table pothead_private.payment_hold_lines enable row level security;
alter table pothead_private.payment_hold_requirements enable row level security;
revoke all on pothead_private.payment_holds,pothead_private.payment_hold_lines,pothead_private.payment_hold_requirements from public,anon,authenticated,service_role;

create function pothead_private.held_capacity(p_drop uuid,p_slot uuid,p_menu text) returns bigint
language sql stable security invoker set search_path='' as $$
 select case when p_menu is null then
 (select coalesce(sum(h.quantity),0) from pothead_private.payment_holds h where h.drop_id=p_drop and h.state='held' and (p_slot is null or h.slot_id=p_slot))
 else (select coalesce(sum(l.quantity),0) from pothead_private.payment_holds h join pothead_private.payment_hold_lines l on l.hold_id=h.id where h.drop_id=p_drop and h.state='held' and (p_slot is null or h.slot_id=p_slot) and l.menu_id=p_menu) end;
$$;
create or replace function pothead_private.stock_balance(p_item uuid) returns table(on_hand numeric,reserved numeric)
language sql volatile security invoker set search_path='' as $$
 select coalesce((select sum(quantity_base) from pothead_private.stock_movements where inventory_item_id=p_item),0)
 -coalesce((select sum(quantity_base) from pothead_private.stock_order_events where inventory_item_id=p_item and kind='consume'),0),
 coalesce((select sum(case when kind='reserve' then quantity_base else -quantity_base end) from pothead_private.stock_order_events where inventory_item_id=p_item),0)+coalesce((select sum(i.quantity_base) from pothead_private.payment_hold_requirements i join pothead_private.payment_holds h on h.id=i.hold_id where i.inventory_item_id=p_item and h.state='held'),0);
$$;

create or replace function pothead_private.place_demo_order(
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
  if qty+(select coalesce(sum(quantity_potatoes),0) from pothead_private.orders where drop_id=p_drop and status<>'cancelled')+pothead_private.held_capacity(p_drop,null,null)>d.capacity_potatoes then raise exception 'PH_CAPACITY_DROP'; end if;
  if qty+(select coalesce(sum(quantity_potatoes),0) from pothead_private.orders where drop_id=p_drop and pickup_slot_id=p_slot and status<>'cancelled')+pothead_private.held_capacity(p_drop,p_slot,null)>s.capacity_potatoes then raise exception 'PH_CAPACITY_SLOT'; end if;

  for x in select value from jsonb_array_elements(canonical) loop
    select di.*,m.name, m.active, r.status as recipe_status into item
      from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id
      join pothead_private.recipe_versions r on r.id=di.recipe_version_id and r.menu_item_id=di.menu_item_id
      where di.drop_id=p_drop and di.menu_item_id=x->>'menu_id';
    if not found then raise exception 'PH_ITEM_UNAVAILABLE'; end if;
    if not item.active or item.recipe_status<>'published' or not exists(select 1 from pothead_private.recipe_components rc where rc.recipe_version_id=item.recipe_version_id)
      or exists(select 1 from pothead_private.recipe_components rc join pothead_private.inventory_items i on i.id=rc.inventory_item_id where rc.recipe_version_id=item.recipe_version_id and not i.active) then raise exception 'PH_ITEM_UNAVAILABLE'; end if;
    if item.price_cents<>(x->>'quoted_price_cents')::integer then raise exception 'PH_STALE_PRICE'; end if;
    if (x->>'quantity')::integer+(select coalesce(sum(ol.quantity_potatoes),0) from pothead_private.order_lines ol join pothead_private.orders o on o.id=ol.order_id where ol.drop_id=p_drop and ol.menu_item_id=item.menu_item_id and o.status<>'cancelled')+pothead_private.held_capacity(p_drop,null,item.menu_item_id)>item.capacity_potatoes then raise exception 'PH_CAPACITY_ITEM'; end if;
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


create or replace function pothead_private.preview_catalog()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare result jsonb;
begin
 perform pothead_private.preview_require_owner();
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',d.id,'label',d.label,'status',d.status,'capacity',d.capacity_potatoes,
 'remaining',greatest(0,d.capacity_potatoes-(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.drop_id=d.id and o.status<>'cancelled')-pothead_private.held_capacity(d.id,null,null)),
 'slots',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'starts_at',s.starts_at,'ends_at',s.ends_at,'remaining',greatest(0,s.capacity_potatoes-(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.pickup_slot_id=s.id and o.status<>'cancelled')-pothead_private.held_capacity(d.id,s.id,null))) order by s.starts_at),'[]'::jsonb) from pothead_private.pickup_slots s where s.drop_id=d.id),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'price_cents',di.price_cents,'remaining',greatest(0,di.capacity_potatoes-(select coalesce(sum(ol.quantity_potatoes),0) from pothead_private.order_lines ol join pothead_private.orders o on o.id=ol.order_id where ol.drop_id=d.id and ol.menu_item_id=m.id and o.status<>'cancelled')-pothead_private.held_capacity(d.id,null,m.id))) order by m.sort_order),'[]'::jsonb) from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id where di.drop_id=d.id and m.active)
 ) order by d.pickup_start_at),'[]'::jsonb) into result
 from (select * from pothead_private.drops order by pickup_start_at desc limit 20) d;
 return result;
end $$;

create or replace function pothead_private.guest_catalog(p_code text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; h text; receipt jsonb;
begin
 h:=pothead_private.require_guest_pass(p_code);
 select jsonb_build_object('order_id',o.id,'quantity',o.quantity_potatoes,'subtotal_cents',o.subtotal_cents,'status',o.status,'mode','demo') into receipt
 from pothead_private.guest_passes g join pothead_private.orders o on o.id=g.order_id where g.digest=h;
 if receipt is not null then return jsonb_build_object('drops','[]'::jsonb,'receipt',receipt); end if;
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',d.id,'label',d.label,'status',d.status,'capacity',d.capacity_potatoes,
 'remaining',greatest(0,d.capacity_potatoes-(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.drop_id=d.id and o.status<>'cancelled')-pothead_private.held_capacity(d.id,null,null)),
 'slots',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'starts_at',s.starts_at,'ends_at',s.ends_at,'remaining',greatest(0,s.capacity_potatoes-(select coalesce(sum(o.quantity_potatoes),0) from pothead_private.orders o where o.pickup_slot_id=s.id and o.status<>'cancelled')-pothead_private.held_capacity(d.id,s.id,null))) order by s.starts_at),'[]'::jsonb) from pothead_private.pickup_slots s where s.drop_id=d.id),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'price_cents',di.price_cents,'remaining',greatest(0,di.capacity_potatoes-(select coalesce(sum(ol.quantity_potatoes),0) from pothead_private.order_lines ol join pothead_private.orders o on o.id=ol.order_id where ol.drop_id=d.id and ol.menu_item_id=m.id and o.status<>'cancelled')-pothead_private.held_capacity(d.id,null,m.id))) order by m.sort_order),'[]'::jsonb) from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id where di.drop_id=d.id and m.active)
 ) order by d.pickup_start_at),'[]'::jsonb) into result
 from (select d.* from pothead_private.drops d join pothead_private.locations l on l.id=d.location_id where d.status='published' and l.active and now()>=d.sales_open_at and now()<d.sales_close_at order by d.pickup_start_at limit 20) d;

 return jsonb_build_object('drops',result,'receipt',null);
end $$;

create function pothead_private.hold_quote(p_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('reservationId',h.id,'lines',(select jsonb_agg(jsonb_build_object('menuId',l.menu_id,'name',l.name,'quantity',l.quantity,'unitCents',l.unit_cents) order by l.menu_id) from pothead_private.payment_hold_lines l where l.hold_id=h.id),'subtotalCents',h.subtotal_cents,'currency','usd','taxMode','fictional-no-tax','createdAt',h.created_epoch,'expiresAt',h.expires_epoch,'state',h.state,'phase',h.phase,'sessionId',h.session_id) from pothead_private.payment_holds h where h.id=p_id;
$$;
create function pothead_private.reserve_test_payment(p_drop uuid,p_slot uuid,p_key uuid,p_lines jsonb) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare d pothead_private.drops%rowtype; s pothead_private.pickup_slots%rowtype; existing pothead_private.payment_holds%rowtype; item record; x jsonb; canonical jsonb; fingerprint text; qty integer; total bigint:=0; t timestamptz; ep bigint; need record;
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

 perform pg_advisory_xact_lock(hashtextextended('pothead-payment:'||p_key::text,0));
 select * into existing from pothead_private.payment_holds where id=p_key;
 if found then
  if existing.fingerprint<>fingerprint then raise exception 'PH_IDEMPOTENCY_CONFLICT'; end if;
  return pothead_private.hold_quote(p_key);
 end if;
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED'; end if;
  select * into d from pothead_private.drops where id=p_drop for update;
  if not found then raise exception 'PH_DROP_CLOSED'; end if;
  t:=clock_timestamp();
  if d.status<>'published' or t<d.sales_open_at or t>=d.sales_close_at or not exists(select 1 from pothead_private.locations l where l.id=d.location_id and l.active) then raise exception 'PH_DROP_CLOSED'; end if;
  select * into s from pothead_private.pickup_slots where id=p_slot and drop_id=p_drop;
  if not found then raise exception 'PH_INVALID_SLOT'; end if;
  if s.starts_at<d.pickup_start_at or s.ends_at>d.pickup_end_at or t>=s.starts_at or exists(
    select 1 from pothead_private.pickup_slots other where other.drop_id=p_drop and other.id<>p_slot and other.starts_at<s.ends_at and other.ends_at>s.starts_at
  ) then raise exception 'PH_INVALID_SLOT'; end if;
  if qty+(select coalesce(sum(quantity_potatoes),0) from pothead_private.orders where drop_id=p_drop and status<>'cancelled')+pothead_private.held_capacity(p_drop,null,null)>d.capacity_potatoes then raise exception 'PH_CAPACITY_DROP'; end if;
  if qty+(select coalesce(sum(quantity_potatoes),0) from pothead_private.orders where drop_id=p_drop and pickup_slot_id=p_slot and status<>'cancelled')+pothead_private.held_capacity(p_drop,p_slot,null)>s.capacity_potatoes then raise exception 'PH_CAPACITY_SLOT'; end if;

  if floor(extract(epoch from t))::bigint+2100>least(extract(epoch from d.sales_close_at),extract(epoch from s.starts_at)) then raise exception 'PH_RESERVATION_WINDOW'; end if;
  for x in select value from jsonb_array_elements(canonical) loop
    select di.*,m.name, m.active, r.status as recipe_status into item
      from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id
      join pothead_private.recipe_versions r on r.id=di.recipe_version_id and r.menu_item_id=di.menu_item_id
      where di.drop_id=p_drop and di.menu_item_id=x->>'menu_id';
    if not found then raise exception 'PH_ITEM_UNAVAILABLE'; end if;
    if not item.active or item.recipe_status<>'published' or not exists(select 1 from pothead_private.recipe_components rc where rc.recipe_version_id=item.recipe_version_id)
      or exists(select 1 from pothead_private.recipe_components rc join pothead_private.inventory_items i on i.id=rc.inventory_item_id where rc.recipe_version_id=item.recipe_version_id and not i.active) then raise exception 'PH_ITEM_UNAVAILABLE'; end if;
    if item.price_cents<>(x->>'quoted_price_cents')::integer then raise exception 'PH_STALE_PRICE'; end if;
    if (x->>'quantity')::integer+(select coalesce(sum(ol.quantity_potatoes),0) from pothead_private.order_lines ol join pothead_private.orders o on o.id=ol.order_id where ol.drop_id=p_drop and ol.menu_item_id=item.menu_item_id and o.status<>'cancelled')+pothead_private.held_capacity(p_drop,null,item.menu_item_id)>item.capacity_potatoes then raise exception 'PH_CAPACITY_ITEM'; end if;
    if item.price_cents not between 1 and 1000000 then raise exception 'PH_INVALID_PAYMENT_QUOTE'; end if;
    total:=total+item.price_cents::bigint*(x->>'quantity')::integer;
  end loop;

 if total<50 then raise exception 'PH_INVALID_PAYMENT_QUOTE'; end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-stock-ledger',0));
 if not exists(select 1 from pothead_private.stock_control where enabled) then raise exception 'PH_STOCK_REQUIRED'; end if;
 -- Recheck time after contention, before inserting the immutable quote.
 ep:=floor(extract(epoch from clock_timestamp()))::bigint;
 if ep+2100>least(extract(epoch from d.sales_close_at),extract(epoch from s.starts_at)) then raise exception 'PH_RESERVATION_WINDOW'; end if;
 insert into pothead_private.payment_holds(id,drop_id,slot_id,fingerprint,quantity,subtotal_cents,created_epoch,expires_epoch) values(p_key,p_drop,p_slot,fingerprint,qty,total,ep,ep+2100);
 insert into pothead_private.payment_hold_lines(hold_id,drop_id,menu_id,recipe_version_id,name,quantity,unit_cents)
 select p_key,p_drop,di.menu_item_id,di.recipe_version_id,m.name,(x.value->>'quantity')::int,di.price_cents
 from jsonb_array_elements(canonical) x(value) join pothead_private.drop_items di on di.drop_id=p_drop and di.menu_item_id=x.value->>'menu_id' join pothead_private.menu_items m on m.id=di.menu_item_id;
 for need in select i.id,i.name,i.base_unit,sum(rc.quantity_base*l.quantity) quantity from pothead_private.payment_hold_lines l join pothead_private.recipe_components rc on rc.recipe_version_id=l.recipe_version_id join pothead_private.inventory_items i on i.id=rc.inventory_item_id where l.hold_id=p_key group by i.id,i.name,i.base_unit loop
  perform pothead_private.stock_assert(need.id,0,need.quantity);
  insert into pothead_private.payment_hold_requirements(hold_id,inventory_item_id,name,unit,quantity_base) values(p_key,need.id,need.name,need.base_unit,need.quantity);
 end loop;
 return pothead_private.hold_quote(p_key);
end $$;
-- Caller must persist "creating" before any network request. Only a privileged,
-- future worker can call these; no caller-supplied facts are exposed to clients.
create function pothead_private.payment_begin_create(p_id uuid) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare h pothead_private.payment_holds%rowtype;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED'; end if;
 select * into h from pothead_private.payment_holds where id=p_id for update;
 if not found or h.state<>'held' or h.phase='attached' or h.expires_epoch-floor(extract(epoch from clock_timestamp()))::bigint<1800 then raise exception 'PH_PAYMENT_REVIEW'; end if;
 update pothead_private.payment_holds set phase='creating' where id=p_id;
 return pothead_private.hold_quote(p_id);
end $$;
create function pothead_private.payment_attach_session(p_id uuid,p_session text) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare h pothead_private.payment_holds%rowtype;
begin
 if p_session is null or p_session !~ '^cs_test_[A-Za-z0-9]+$' then raise exception 'PH_PAYMENT_REVIEW'; end if;
 select * into h from pothead_private.payment_holds where id=p_id for update;
 if not found or h.state<>'held' or h.phase='unstarted' or (h.session_id is not null and h.session_id<>p_session) then raise exception 'PH_PAYMENT_REVIEW'; end if;
 update pothead_private.payment_holds set phase='attached',session_id=p_session where id=p_id;
 return pothead_private.hold_quote(p_id);
end $$;
create function pothead_private.payment_release_unsent(p_id uuid) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare h pothead_private.payment_holds%rowtype; d uuid;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED'; end if;
 select drop_id into d from pothead_private.payment_holds where id=p_id;
 if not found then raise exception 'PH_PAYMENT_REVIEW'; end if;
 perform 1 from pothead_private.drops where id=d for update;
 perform pg_advisory_xact_lock(hashtextextended('pothead-stock-ledger',0));
 select * into h from pothead_private.payment_holds where id=p_id for update;
 if h.phase<>'unstarted' or h.expires_epoch>floor(extract(epoch from clock_timestamp()))::bigint then raise exception 'PH_PAYMENT_REVIEW'; end if;
 if h.state='held' then update pothead_private.payment_holds set state='released',released_at=clock_timestamp(),release_reason='never_sent' where id=p_id; end if;
 return pothead_private.hold_quote(p_id);
end $$;
-- Attached/uncertain sessions cannot be released by a timer. Verified Stripe
-- expiry and conversion are intentionally not implemented in this installment.
revoke all on function pothead_private.held_capacity(uuid,uuid,text),pothead_private.hold_quote(uuid),pothead_private.reserve_test_payment(uuid,uuid,uuid,jsonb),pothead_private.payment_begin_create(uuid),pothead_private.payment_attach_session(uuid,text),pothead_private.payment_release_unsent(uuid) from public,anon,authenticated,service_role;
commit;
