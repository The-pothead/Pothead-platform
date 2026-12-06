-- PH-022A: append-only inventory movement ledger, preview only.
begin;
create table pothead_private.stock_movements(
 id uuid primary key,
 inventory_item_id uuid not null references pothead_private.inventory_items(id) on delete restrict,
 kind text not null check(kind in ('opening','purchase','adjustment','waste')),
 quantity_base numeric(18,3) not null check(quantity_base between -1000000000000 and 1000000000000 and quantity_base<>0),
 purchase_cost_cents bigint check(purchase_cost_cents between 0 and 1000000000),
 note text not null check(length(trim(note)) between 1 and 300),
 actor_user_id uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default clock_timestamp(),
 check((kind='purchase' and quantity_base>0 and purchase_cost_cents is not null)
 or (kind='opening' and quantity_base>0 and purchase_cost_cents is null)
 or (kind='adjustment' and purchase_cost_cents is null)
 or (kind='waste' and quantity_base<0 and purchase_cost_cents is null))
);
create index stock_movements_item_idx on pothead_private.stock_movements(inventory_item_id,created_at);
create index stock_movements_actor_idx on pothead_private.stock_movements(actor_user_id);
create unique index stock_opening_once_idx on pothead_private.stock_movements(inventory_item_id) where kind='opening';
alter table pothead_private.stock_movements enable row level security;
revoke all on pothead_private.stock_movements from public,anon,authenticated,service_role;

create function pothead_private.preview_stock() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform pothead_private.preview_require_owner();
 return jsonb_build_object('items',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'sku',i.sku,'name',i.name,'kind',i.kind,'unit',i.base_unit,'on_hand',coalesce(s.h,0),'purchase_cents',coalesce(s.cost,0)) order by i.name),'[]'::jsonb) from pothead_private.inventory_items i left join lateral (select sum(quantity_base) h,sum(purchase_cost_cents) cost from pothead_private.stock_movements where inventory_item_id=i.id) s on true where i.active),
 'movements',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'item',i.name,'unit',i.base_unit,'kind',m.kind,'quantity',m.quantity_base,'cost_cents',m.purchase_cost_cents,'note',m.note,'created_at',m.created_at) order by m.created_at desc),'[]'::jsonb) from (select * from pothead_private.stock_movements order by created_at desc limit 100) m join pothead_private.inventory_items i on i.id=m.inventory_item_id));
end $$;

create function pothead_private.preview_stock_move(p_id uuid,p_item uuid,p_kind text,p_quantity numeric,p_unit text,p_cost bigint,p_note text) returns jsonb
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
 if p_kind='opening' and exists(select 1 from pothead_private.stock_movements where inventory_item_id=p_item) then raise exception 'PH_OPENING_EXISTS'; end if;
 if (select coalesce(sum(quantity_base),0) from pothead_private.stock_movements where inventory_item_id=p_item)+q<0 then raise exception 'PH_STOCK_SHORTAGE'; end if;
 insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(p_id,p_item,p_kind,q,p_cost,trim(p_note),auth.uid());
 return jsonb_build_object('id',p_id,'quantity_base',q);
end $$;
create function public.pothead_preview_stock() returns jsonb language sql stable security invoker set search_path='' as $$ select pothead_private.preview_stock(); $$;
create function public.pothead_preview_stock_move(p_id uuid,p_item uuid,p_kind text,p_quantity numeric,p_unit text,p_cost bigint,p_note text) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_stock_move(p_id,p_item,p_kind,p_quantity,p_unit,p_cost,p_note); $$;
revoke all on function pothead_private.preview_stock(),pothead_private.preview_stock_move(uuid,uuid,text,numeric,text,bigint,text),public.pothead_preview_stock(),public.pothead_preview_stock_move(uuid,uuid,text,numeric,text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.preview_stock(),pothead_private.preview_stock_move(uuid,uuid,text,numeric,text,bigint,text),public.pothead_preview_stock(),public.pothead_preview_stock_move(uuid,uuid,text,numeric,text,bigint,text) to authenticated;
commit;
