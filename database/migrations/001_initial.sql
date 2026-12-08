-- PH-012 candidate migration. Apply only to a disposable database until release approval.
-- PostgreSQL 17 / Supabase. No production credentials, live orders or owner accounts.
begin;
create schema pothead_private;
revoke all on schema pothead_private from public, anon, authenticated, service_role;

create table pothead_private.owner_account (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create table pothead_private.menu_items (
  id text primary key check (id ~ '^[a-z][a-z0-9-]{0,62}$'),
  name text not null check (length(trim(name)) between 1 and 120),
  active boolean not null default false,
  sort_order integer not null unique check (sort_order > 0),
  created_at timestamptz not null default now()
);
create table pothead_private.inventory_items (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique check (length(trim(sku)) between 1 and 80),
  name text not null check (length(trim(name)) between 1 and 120),
  kind text not null check (kind in ('ingredient','packaging','supply')),
  base_unit text not null check (base_unit in ('g','ml','each')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table pothead_private.recipe_versions (
  id uuid primary key default gen_random_uuid(),
  menu_item_id text not null references pothead_private.menu_items(id) on delete restrict,
  version integer not null check (version > 0),
  status text not null default 'draft' check (status in ('draft','published','retired')),
  price_cents integer check (price_cents is null or price_cents >= 0),
  allergen_notes text,
  description text,
  created_at timestamptz not null default now(),
  unique(menu_item_id,version),
  unique(id,menu_item_id),
  check (status = 'draft' or price_cents is not null)
);
create table pothead_private.recipe_components (
  recipe_version_id uuid not null references pothead_private.recipe_versions(id) on delete restrict,
  inventory_item_id uuid not null references pothead_private.inventory_items(id) on delete restrict,
  quantity_base numeric(14,3) not null check (quantity_base > 0 and quantity_base < 'Infinity'::numeric),
  primary key(recipe_version_id,inventory_item_id)
);
create index recipe_components_inventory_idx on pothead_private.recipe_components(inventory_item_id);

create table pothead_private.locations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  pickup_instructions text,
  active boolean not null default false
);
create table pothead_private.drops (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references pothead_private.locations(id) on delete restrict,
  label text not null check (length(trim(label)) between 1 and 120),
  status text not null default 'draft' check (status in ('draft','published','closed','cancelled')),
  capacity_potatoes integer not null check (capacity_potatoes > 0),
  pickup_interval_minutes integer not null default 20 check (pickup_interval_minutes between 1 and 1440),
  sales_open_at timestamptz not null,
  sales_close_at timestamptz not null,
  pickup_start_at timestamptz not null,
  pickup_end_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (sales_open_at < sales_close_at),
  check (pickup_start_at < pickup_end_at),
  check (sales_close_at <= pickup_end_at)
);
create index drops_location_idx on pothead_private.drops(location_id);
create index drops_sales_idx on pothead_private.drops(status,sales_open_at,sales_close_at);
create table pothead_private.pickup_slots (
  id uuid primary key default gen_random_uuid(),
  drop_id uuid not null references pothead_private.drops(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity_potatoes integer not null check (capacity_potatoes > 0),
  check (starts_at < ends_at),
  unique(drop_id,starts_at),
  unique(id,drop_id)
);
create table pothead_private.drop_items (
  drop_id uuid not null references pothead_private.drops(id) on delete restrict,
  menu_item_id text not null references pothead_private.menu_items(id) on delete restrict,
  recipe_version_id uuid not null,
  price_cents integer not null check (price_cents >= 0),
  capacity_potatoes integer not null check (capacity_potatoes > 0),
  primary key(drop_id,menu_item_id),
  foreign key(recipe_version_id,menu_item_id) references pothead_private.recipe_versions(id,menu_item_id) on delete restrict,
  unique(drop_id,menu_item_id,recipe_version_id)
);
create index drop_items_recipe_idx on pothead_private.drop_items(recipe_version_id,menu_item_id);

create table pothead_private.orders (
  id uuid primary key default gen_random_uuid(),
  drop_id uuid not null references pothead_private.drops(id) on delete restrict,
  pickup_slot_id uuid not null,
  -- PH-014 will compute fingerprint and totals server-side inside one transaction.
  idempotency_key uuid not null unique,
  request_fingerprint text not null check (request_fingerprint ~ '^[a-f0-9]{64}$'),
  mode text not null default 'demo' check (mode = 'demo'),
  status text not null default 'confirmed' check (status in ('confirmed','preparing','ready','collected','cancelled')),
  quantity_potatoes integer not null check (quantity_potatoes between 1 and 4),
  subtotal_cents bigint not null check (subtotal_cents >= 0),
  created_at timestamptz not null default now(),
  foreign key(pickup_slot_id,drop_id) references pothead_private.pickup_slots(id,drop_id) on delete restrict,
  unique(id,drop_id)
);
create index orders_drop_slot_idx on pothead_private.orders(drop_id,pickup_slot_id,status);
create index orders_slot_fk_idx on pothead_private.orders(pickup_slot_id,drop_id);

create table pothead_private.order_lines (
  order_id uuid not null,
  drop_id uuid not null,
  menu_item_id text not null,
  recipe_version_id uuid not null,
  menu_name_snapshot text not null check (length(trim(menu_name_snapshot)) between 1 and 120),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  quantity_potatoes integer not null check (quantity_potatoes between 1 and 4),
  line_subtotal_cents bigint generated always as (unit_price_cents::bigint * quantity_potatoes) stored,
  primary key(order_id,menu_item_id),
  foreign key(order_id,drop_id) references pothead_private.orders(id,drop_id) on delete restrict,
  foreign key(drop_id,menu_item_id,recipe_version_id) references pothead_private.drop_items(drop_id,menu_item_id,recipe_version_id) on delete restrict
);
create index order_lines_drop_item_idx on pothead_private.order_lines(drop_id,menu_item_id,recipe_version_id);

-- Defense in depth. No client or server service-role grants yet; later migrations
-- must expose only reviewed narrow operations. No permissive policies at this stage.
alter table pothead_private.owner_account enable row level security;
alter table pothead_private.menu_items enable row level security;
alter table pothead_private.inventory_items enable row level security;
alter table pothead_private.recipe_versions enable row level security;
alter table pothead_private.recipe_components enable row level security;
alter table pothead_private.locations enable row level security;
alter table pothead_private.drops enable row level security;
alter table pothead_private.pickup_slots enable row level security;
alter table pothead_private.drop_items enable row level security;
alter table pothead_private.orders enable row level security;
alter table pothead_private.order_lines enable row level security;
revoke all on all tables in schema pothead_private from public, anon, authenticated, service_role;
revoke all on all sequences in schema pothead_private from public, anon, authenticated, service_role;
alter default privileges in schema pothead_private revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema pothead_private revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema pothead_private revoke execute on functions from public, anon, authenticated, service_role;

insert into pothead_private.menu_items(id,name,sort_order) values
 ('po-taco','The Po-Taco',1),('classic','The Classic',2),('pot-of-gold','The Pot of Gold',3),
 ('pothead','The Pothead',4),('hangover','The Hangover',5),('hotbox','The Hotbox',6);
commit;
