-- PH-024: preview financial planning. No payments or accounting recognition.
begin;
create table pothead_private.drop_expenses(
 id uuid primary key,
 drop_id uuid not null references pothead_private.drops(id) on delete restrict,
 category text not null check(category in ('labor','fuel','rent','utilities','marketing','fees','other')),
 description text not null check(length(trim(description)) between 1 and 200),
 amount_cents bigint not null check(amount_cents between 1 and 100000000),
 incurred_on date not null,
 actor_user_id uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default clock_timestamp(),
 voided_at timestamptz,
 void_reason text,
 check((voided_at is null and void_reason is null) or (voided_at is not null and length(trim(void_reason)) between 1 and 200))
);
create index drop_expenses_drop_idx on pothead_private.drop_expenses(drop_id,incurred_on);
create index drop_expenses_actor_idx on pothead_private.drop_expenses(actor_user_id);
alter table pothead_private.drop_expenses enable row level security;
revoke all on pothead_private.drop_expenses from public,anon,authenticated,service_role;
create function pothead_private.preview_expense(p_id uuid,p_drop uuid,p_category text,p_description text,p_amount bigint,p_date date) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare x pothead_private.drop_expenses%rowtype;
begin
 perform pothead_private.preview_require_owner();
 if p_id is null or p_drop is null or not exists(select 1 from pothead_private.drops where id=p_drop) or p_category is null or p_category not in ('labor','fuel','rent','utilities','marketing','fees','other') or p_description is null or length(trim(p_description)) not between 1 and 200 or p_amount is null or p_amount not between 1 and 100000000 or p_date is null or p_date not between date '2000-01-01' and date '2100-12-31' then raise exception 'PH_INVALID_EXPENSE'; end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-expense:'||p_id::text,0));
 perform pothead_private.preview_require_owner();
 select * into x from pothead_private.drop_expenses where id=p_id;
 if found then
  if (x.drop_id,x.category,x.description,x.amount_cents,x.incurred_on) is distinct from (p_drop,p_category,trim(p_description),p_amount,p_date) then raise exception 'PH_IDEMPOTENCY_CONFLICT'; end if;
  return jsonb_build_object('id',x.id,'voided',x.voided_at is not null);
 end if;
 insert into pothead_private.drop_expenses(id,drop_id,category,description,amount_cents,incurred_on,actor_user_id) values(p_id,p_drop,p_category,trim(p_description),p_amount,p_date,auth.uid());
 return jsonb_build_object('id',p_id,'voided',false);
end $$;
create function pothead_private.preview_void_expense(p_id uuid,p_reason text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare x pothead_private.drop_expenses%rowtype;
begin
 perform pothead_private.preview_require_owner();
 if p_reason is null or length(trim(p_reason)) not between 1 and 200 then raise exception 'PH_INVALID_EXPENSE'; end if;
 select * into x from pothead_private.drop_expenses where id=p_id for update;
 if not found then raise exception 'PH_INVALID_EXPENSE'; end if;
 perform pothead_private.preview_require_owner();
 if x.voided_at is not null then
  if x.void_reason<>trim(p_reason) then raise exception 'PH_IDEMPOTENCY_CONFLICT'; end if;
 else
  update pothead_private.drop_expenses set voided_at=clock_timestamp(),void_reason=trim(p_reason) where id=p_id;
 end if;
 return jsonb_build_object('id',p_id,'voided',true);
end $$;
create function pothead_private.preview_finance(p_drop uuid,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or not exists(select 1 from pothead_private.drops where id=p_drop) or p_offset is null or p_offset not between 0 and 1000000 then raise exception 'PH_INVALID_FINANCE_FILTER'; end if;
 with latest_cost as materialized (
  select distinct on (inventory_item_id) inventory_item_id,purchase_cost_cents::numeric/quantity_base as unit_cost
  from pothead_private.stock_movements where kind='purchase' order by inventory_item_id,created_at desc,id desc
 ), recipe_cost as materialized (
  select rc.recipe_version_id,count(*) filter(where c.unit_cost is null) as missing,
   sum(rc.quantity_base*c.unit_cost) as cost
  from pothead_private.recipe_components rc left join latest_cost c on c.inventory_item_id=rc.inventory_item_id group by rc.recipe_version_id
 ), menu as (
  select di.menu_item_id,m.name,rv.version,di.price_cents,coalesce(r.missing,1) as missing_components,
  case when r.missing=0 then round(r.cost)::bigint end as estimated_unit_cost_cents
  from pothead_private.drop_items di join pothead_private.menu_items m on m.id=di.menu_item_id join pothead_private.recipe_versions rv on rv.id=di.recipe_version_id left join recipe_cost r on r.recipe_version_id=rv.id where di.drop_id=p_drop
 ), sold as (
  select l.menu_item_id,l.menu_name_snapshot as name,l.recipe_version_id,l.quantity_potatoes,l.line_subtotal_cents,o.status,
   case when r.missing=0 then r.cost*l.quantity_potatoes end as est
  from pothead_private.order_lines l join pothead_private.orders o on o.id=l.order_id left join recipe_cost r on r.recipe_version_id=l.recipe_version_id
  where o.drop_id=p_drop and o.mode='demo' and o.status<>'cancelled'
 ), sales as (
  select coalesce(sum(o.subtotal_cents) filter(where o.status<>'cancelled'),0) as booked_cents,
  coalesce(sum(o.subtotal_cents) filter(where o.status='collected'),0) as collected_cents,
  coalesce(sum(o.subtotal_cents) filter(where o.status='cancelled'),0) as cancelled_cents,
  coalesce(sum(o.quantity_potatoes) filter(where o.status<>'cancelled'),0) as potatoes,
  coalesce(sum(o.quantity_potatoes) filter(where o.status='collected'),0) as collected_potatoes
  from pothead_private.orders o where o.drop_id=p_drop and o.mode='demo'
 ), costs as (
  select count(*) filter(where est is null) as missing_lines,
  case when count(*) filter(where est is null)=0 then round(coalesce(sum(est),0))::bigint end as estimated_booked_cost_cents,
  case when count(*) filter(where status='collected' and est is null)=0 then round(coalesce(sum(est) filter(where status='collected'),0))::bigint end as estimated_collected_cost_cents
  from sold
 ), expenses as (
  select coalesce(sum(amount_cents) filter(where voided_at is null),0) as expense_cents,count(*) as expense_count from pothead_private.drop_expenses where drop_id=p_drop
 )
 select jsonb_build_object(
 'sales',(select to_jsonb(s) from sales s),
 'costs',(select to_jsonb(c) from costs c),
 'expense_cents',(select expense_cents from expenses),
 'expense_count',(select expense_count from expenses),
 'estimated_booked_contribution_cents',(select booked_cents-estimated_booked_cost_cents-expense_cents from sales cross join costs cross join expenses),
 'purchase_spend_all_drops_cents',(select coalesce(sum(purchase_cost_cents),0) from pothead_private.stock_movements where kind='purchase'),
 'menu',(select coalesce(jsonb_agg(to_jsonb(m) order by m.name),'[]'::jsonb) from menu m),
 'expenses',(select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'category',e.category,'description',e.description,'amount_cents',e.amount_cents,'incurred_on',e.incurred_on,'voided_at',e.voided_at,'void_reason',e.void_reason) order by e.incurred_on desc,e.created_at desc,e.id),'[]'::jsonb) from (select * from pothead_private.drop_expenses where drop_id=p_drop order by incurred_on desc,created_at desc,id limit 50 offset p_offset) e)
 ) into result;
 return result;
end $$;
create function public.pothead_preview_finance(p_drop uuid,p_offset integer) returns jsonb language sql stable security invoker set search_path='' as $$ select pothead_private.preview_finance(p_drop,p_offset); $$;
create function public.pothead_preview_expense(p_id uuid,p_drop uuid,p_category text,p_description text,p_amount bigint,p_date date) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_expense(p_id,p_drop,p_category,p_description,p_amount,p_date); $$;
create function public.pothead_preview_void_expense(p_id uuid,p_reason text) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_void_expense(p_id,p_reason); $$;
revoke all on function pothead_private.preview_finance(uuid,integer),pothead_private.preview_expense(uuid,uuid,text,text,bigint,date),pothead_private.preview_void_expense(uuid,text),public.pothead_preview_finance(uuid,integer),public.pothead_preview_expense(uuid,uuid,text,text,bigint,date),public.pothead_preview_void_expense(uuid,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.preview_finance(uuid,integer),pothead_private.preview_expense(uuid,uuid,text,text,bigint,date),pothead_private.preview_void_expense(uuid,text),public.pothead_preview_finance(uuid,integer),public.pothead_preview_expense(uuid,uuid,text,text,bigint,date),public.pothead_preview_void_expense(uuid,text) to authenticated;
commit;
