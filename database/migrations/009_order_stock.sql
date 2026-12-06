-- PH-022B: transactional order stock events; opt-in preview enforcement.
begin;
create table pothead_private.stock_control(singleton boolean primary key default true check(singleton),enabled boolean not null default false,enabled_at timestamptz);
insert into pothead_private.stock_control default values;
alter table pothead_private.order_inventory_requirements add column stock_tracked boolean not null default false;
create table pothead_private.stock_order_events(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references pothead_private.orders(id) on delete restrict,
 inventory_item_id uuid not null references pothead_private.inventory_items(id) on delete restrict,
 kind text not null check(kind in ('reserve','release','consume')),
 quantity_base numeric(18,3) not null check(quantity_base>0 and quantity_base<='1000000000000'::numeric),
 created_at timestamptz not null default clock_timestamp(),
 unique(order_id,inventory_item_id,kind)
);
create index stock_order_events_item_idx on pothead_private.stock_order_events(inventory_item_id,created_at);
alter table pothead_private.stock_control enable row level security;
alter table pothead_private.stock_order_events enable row level security;
revoke all on pothead_private.stock_control,pothead_private.stock_order_events from public,anon,authenticated,service_role;
create function pothead_private.stock_balance(p_item uuid) returns table(on_hand numeric,reserved numeric)
language sql volatile security invoker set search_path='' as $$
 select coalesce((select sum(quantity_base) from pothead_private.stock_movements where inventory_item_id=p_item),0)
 -coalesce((select sum(quantity_base) from pothead_private.stock_order_events where inventory_item_id=p_item and kind='consume'),0),
 coalesce((select sum(case when kind='reserve' then quantity_base else -quantity_base end) from pothead_private.stock_order_events where inventory_item_id=p_item),0);
$$;
create function pothead_private.stock_assert(p_item uuid,p_hand numeric,p_reserved numeric) returns void
language plpgsql volatile security invoker set search_path='' as $$
declare h numeric; r numeric;
begin
 select on_hand+p_hand,reserved+p_reserved into h,r from pothead_private.stock_balance(p_item);
 if h<0 or r<0 or h<r then raise exception 'PH_STOCK_SHORTAGE'; end if;
end $$;
create function pothead_private.stock_requirement_event() returns trigger
language plpgsql volatile security invoker set search_path='' as $$
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-stock-ledger',0));
 if tg_op='INSERT' then
  new.stock_tracked:=(select enabled from pothead_private.stock_control where singleton);
  if new.stock_tracked then
   if new.state<>'allocated' then raise exception 'PH_INVALID_STOCK_EVENT'; end if;
   perform pothead_private.stock_assert(new.inventory_item_id,0,new.quantity_base);
   insert into pothead_private.stock_order_events(order_id,inventory_item_id,kind,quantity_base) values(new.order_id,new.inventory_item_id,'reserve',new.quantity_base);
  end if;
 else
  if (new.order_id,new.inventory_item_id,new.quantity_base,new.stock_tracked) is distinct from (old.order_id,old.inventory_item_id,old.quantity_base,old.stock_tracked) then raise exception 'PH_INVALID_STOCK_EVENT'; end if;
  if old.stock_tracked and new.state<>old.state then
   if old.state<>'allocated' or new.state not in ('released','used') then raise exception 'PH_INVALID_STOCK_EVENT'; end if;
   perform pothead_private.stock_assert(new.inventory_item_id,case when new.state='used' then -new.quantity_base else 0 end,-new.quantity_base);
   insert into pothead_private.stock_order_events(order_id,inventory_item_id,kind,quantity_base) values(new.order_id,new.inventory_item_id,case when new.state='used' then 'consume' else 'release' end,new.quantity_base);
  end if;
 end if;
 return new;
end $$;
create trigger stock_requirement_event before insert or update on pothead_private.order_inventory_requirements for each row execute function pothead_private.stock_requirement_event();
create or replace function pothead_private.preview_stock_move(p_id uuid,p_item uuid,p_kind text,p_quantity numeric,p_unit text,p_cost bigint,p_note text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare i pothead_private.inventory_items%rowtype; m pothead_private.stock_movements%rowtype; q numeric; factor numeric;
begin
 perform pothead_private.preview_require_owner();
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED'; end if;
 if p_id is null or p_item is null or p_kind is null or p_kind not in ('opening','purchase','adjustment','waste') or p_quantity is null or not(p_quantity between -1000000000 and 1000000000) or p_quantity=0 or p_unit is null or p_note is null or length(trim(p_note)) not between 1 and 300 or (p_kind='purchase' and (p_cost is null or p_cost not between 0 and 1000000000)) or (p_kind<>'purchase' and p_cost is not null) then raise exception 'PH_INVALID_STOCK_EVENT'; end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-stock-ledger',0));
 perform pothead_private.preview_require_owner();
 select * into i from pothead_private.inventory_items where id=p_item and active;
 if not found then raise exception 'PH_INVALID_INVENTORY'; end if;
 factor:=case when p_unit=i.base_unit then 1 when i.base_unit='g' and p_unit='kg' then 1000 when i.base_unit='g' and p_unit='lb' then 453.59237 when i.base_unit='g' and p_unit='oz' then 28.349523125 when i.base_unit='ml' and p_unit='l' then 1000 when i.base_unit='ml' and p_unit='fl_oz' then 29.5735295625 else null end;
 if factor is null or (i.base_unit='each' and p_quantity<>trunc(p_quantity)) then raise exception 'PH_INVALID_STOCK_EVENT'; end if;
 q:=round(p_quantity*factor,3);
 if q=0 or abs(q)>1000000000000 or (p_kind in ('opening','purchase','waste') and q<=0) then raise exception 'PH_INVALID_STOCK_EVENT'; end if;
 if p_kind='waste' then q:=-q; end if;
 select * into m from pothead_private.stock_movements where id=p_id;
 if found then
  if (m.inventory_item_id,m.kind,m.quantity_base,m.purchase_cost_cents,m.note) is distinct from (p_item,p_kind,q,p_cost,trim(p_note)) then raise exception 'PH_IDEMPOTENCY_CONFLICT'; end if;
  return jsonb_build_object('id',m.id,'quantity_base',m.quantity_base);
 end if;
 if p_kind='opening' and (exists(select 1 from pothead_private.stock_movements where inventory_item_id=p_item) or exists(select 1 from pothead_private.stock_order_events where inventory_item_id=p_item)) then raise exception 'PH_OPENING_EXISTS'; end if;
 perform pothead_private.stock_assert(p_item,q,0);
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(p_id,p_item,p_kind,q,p_cost,trim(p_note),auth.uid());
 return jsonb_build_object('id',p_id,'quantity_base',q);
end $$;

create or replace function pothead_private.preview_stock() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform pothead_private.preview_require_owner();
 return jsonb_build_object('enabled',(select enabled from pothead_private.stock_control where singleton),'legacy_allocations',(select count(*) from pothead_private.order_inventory_requirements where state='allocated' and not stock_tracked),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'sku',i.sku,'name',i.name,'kind',i.kind,'unit',i.base_unit,'on_hand',b.on_hand,'reserved',b.reserved,'available',b.on_hand-b.reserved,'purchase_cents',coalesce((select sum(purchase_cost_cents) from pothead_private.stock_movements where inventory_item_id=i.id),0)) order by i.name),'[]'::jsonb) from pothead_private.inventory_items i cross join lateral pothead_private.stock_balance(i.id) b where i.active),
 'movements',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'item',i.name,'unit',i.base_unit,'kind',m.kind,'quantity',m.quantity,'reserved_delta',m.reserved_delta,'cost_cents',m.cost_cents,'note',m.note,'created_at',m.created_at) order by m.created_at desc),'[]'::jsonb) from
 (select * from (select id,inventory_item_id,kind,quantity_base as quantity,0::numeric as reserved_delta,purchase_cost_cents as cost_cents,note,created_at from pothead_private.stock_movements union all select id,inventory_item_id,kind,case when kind='consume' then -quantity_base else 0 end,case when kind='reserve' then quantity_base else -quantity_base end,null::bigint,'Order '||order_id::text,created_at from pothead_private.stock_order_events) all_events order by created_at desc limit 100) m join pothead_private.inventory_items i on i.id=m.inventory_item_id));
end $$;
create function pothead_private.preview_enable_stock() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 perform pothead_private.preview_require_owner();
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'PH_ISOLATION_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-stock-ledger',0));
 perform pothead_private.preview_require_owner();
 if (select enabled from pothead_private.stock_control where singleton) then return jsonb_build_object('enabled',true); end if;
 if exists(select 1 from pothead_private.order_inventory_requirements where state='allocated' and not stock_tracked) then raise exception 'PH_LEGACY_ALLOCATIONS'; end if;
 if not exists(select 1 from pothead_private.inventory_items i cross join lateral pothead_private.stock_balance(i.id) b where b.on_hand>0) then raise exception 'PH_STOCK_EMPTY'; end if;
 update pothead_private.stock_control set enabled=true,enabled_at=clock_timestamp() where singleton;
 return jsonb_build_object('enabled',true);
end $$;
create function public.pothead_preview_enable_stock() returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_enable_stock(); $$;
revoke all on function pothead_private.stock_balance(uuid),pothead_private.stock_assert(uuid,numeric,numeric),pothead_private.stock_requirement_event(),pothead_private.preview_enable_stock(),public.pothead_preview_enable_stock() from public,anon,authenticated,service_role;
grant execute on function pothead_private.preview_enable_stock(),public.pothead_preview_enable_stock() to authenticated;
commit;
