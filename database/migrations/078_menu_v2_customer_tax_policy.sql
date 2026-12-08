-- PH-051M4: explicit sandbox tax policy per immutable menu snapshot.
-- Configured candidates are calculation-only. Do not authorize nonzero Stripe tax.
begin;
create table pothead_private.menu_v2_customer_tax_policies(
 drop_id uuid not null,
 revision integer not null,
 mode text not null check(mode in ('fictional_no_tax','configured')),
 rate_basis_points integer not null check(rate_basis_points between 0 and 10000),
 rounding text not null check(rounding in ('order_half_up','line_half_up')),
 taxable jsonb not null check(jsonb_typeof(taxable)='object'),
 jurisdiction_note text not null check(char_length(jurisdiction_note) between 1 and 200 and jurisdiction_note=btrim(jurisdiction_note) and jurisdiction_note !~ '[[:cntrl:]]'),
 saved_at timestamptz not null default clock_timestamp(),
 primary key(drop_id,revision),
 foreign key(drop_id,revision) references pothead_private.menu_v2_drop_snapshots(drop_id,revision),
 check(mode<>'fictional_no_tax' or rate_basis_points=0)
);
alter table pothead_private.menu_v2_customer_tax_policies enable row level security;
revoke all on pothead_private.menu_v2_customer_tax_policies from public,anon,authenticated,service_role;
create function pothead_private.menu_v2_customer_tax_calculate(p_policy jsonb,p_lines jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare l jsonb;k text;rate integer;sub bigint:=0;taxable_sum bigint:=0;line_tax bigint:=0;tax bigint;n bigint;keys text[]:='{}';classes jsonb;
begin
 if jsonb_typeof(p_policy) is distinct from 'object' or jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'PH_INVALID_TAX_POLICY';end if;
 if jsonb_array_length(p_lines) not between 1 and 200 or not pothead_private.menu_v2_int(p_policy->'rateBasisPoints',0,10000) or coalesce(p_policy->>'rounding','') not in ('order_half_up','line_half_up') or coalesce(p_policy->>'mode','') not in ('fictional_no_tax','configured') then raise exception 'PH_INVALID_TAX_POLICY';end if;
 rate:=(p_policy->>'rateBasisPoints')::integer;classes:=p_policy->'taxable';
 if jsonb_typeof(classes) is distinct from 'object' then raise exception 'PH_INVALID_TAX_POLICY';end if;
 if (select count(*) from jsonb_object_keys(classes))<>6 or not(classes ?& array['potato','topping','container','combo','side','drink']) or exists(select 1 from jsonb_each(classes) where jsonb_typeof(value)<>'boolean') then raise exception 'PH_INVALID_TAX_POLICY';end if;
 if p_policy->>'mode'='fictional_no_tax' and (rate<>0 or exists(select 1 from jsonb_each(classes) where value='true'::jsonb)) then raise exception 'PH_INVALID_TAX_POLICY';end if;
 for l in select value from jsonb_array_elements(p_lines) loop
  if jsonb_typeof(l) is distinct from 'object' or not pothead_private.menu_v2_text(l->'id',1,160) or not pothead_private.menu_v2_int(l->'cents',0,99999999) or l->>'id'=any(keys) or not(classes ? coalesce(l->>'kind','')) then raise exception 'PH_INVALID_TAX_POLICY';end if;
  keys:=array_append(keys,l->>'id');n:=(l->>'cents')::bigint;k:=l->>'kind';sub:=sub+n;
  if classes->k='true'::jsonb then taxable_sum:=taxable_sum+n;line_tax:=line_tax+(n*rate+5000)/10000;end if;
 end loop;
 tax:=case when p_policy->>'rounding'='order_half_up' then (taxable_sum*rate+5000)/10000 else line_tax end;
 if sub+tax>99999999 then raise exception 'PH_INVALID_TAX_POLICY';end if;
 return jsonb_build_object('subtotalCents',sub,'taxableCents',taxable_sum,'taxCents',tax,'totalCents',sub+tax,'previewOnly',true);
end $$;
create function pothead_private.menu_v2_customer_tax_owner(p_action text,p_drop uuid,p_revision integer,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare t pothead_private.menu_v2_customer_tax_policies%rowtype;d pothead_private.drops%rowtype;frozen boolean;policy jsonb;note text;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_revision is null or p_revision<1 or coalesce(p_action,'') not in ('read','save','preview') then raise exception 'PH_INVALID_TAX_POLICY';end if;
 select * into d from pothead_private.drops where id=p_drop for update;
 if not found or not exists(select 1 from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop and revision=p_revision) then raise exception 'PH_INVALID_TAX_POLICY';end if;
 select exists(select 1 from pothead_private.menu_v2_customer_publications where drop_id=p_drop) into frozen;
 select * into t from pothead_private.menu_v2_customer_tax_policies where drop_id=p_drop and revision=p_revision;
 if p_action='save' then
  if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>4096 or not(p_payload ?& array['mode','rateBasisPoints','rounding','taxable','jurisdictionNote']) or (select count(*) from jsonb_object_keys(p_payload))<>5 then raise exception 'PH_INVALID_TAX_POLICY';end if;
  perform pothead_private.menu_v2_customer_tax_calculate(p_payload,'[{"id":"validation","kind":"potato","cents":100}]');
  note:=p_payload->>'jurisdictionNote';
  if jsonb_typeof(p_payload->'jurisdictionNote') is distinct from 'string' or char_length(note) not between 1 and 200 or note<>btrim(note) or note ~ '[[:cntrl:]]' then raise exception 'PH_INVALID_TAX_POLICY';end if;
  if frozen or d.status<>'draft' or p_revision is distinct from (select max(revision) from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop) then raise exception 'PH_TAX_POLICY_LOCKED';end if;
  insert into pothead_private.menu_v2_customer_tax_policies(drop_id,revision,mode,rate_basis_points,rounding,taxable,jurisdiction_note)
  values(p_drop,p_revision,p_payload->>'mode',(p_payload->>'rateBasisPoints')::integer,p_payload->>'rounding',p_payload->'taxable',note)
  on conflict(drop_id,revision) do update set mode=excluded.mode,rate_basis_points=excluded.rate_basis_points,rounding=excluded.rounding,taxable=excluded.taxable,jurisdiction_note=excluded.jurisdiction_note,saved_at=clock_timestamp() returning * into t;
 elsif p_action='read' and p_payload is not null then raise exception 'PH_INVALID_TAX_POLICY';end if;
 if t.drop_id is not null then policy:=jsonb_build_object('mode',t.mode,'rateBasisPoints',t.rate_basis_points,'rounding',t.rounding,'taxable',t.taxable,'jurisdictionNote',t.jurisdiction_note);end if;
 if p_action='preview' then
  if policy is null then raise exception 'PH_V2_TAX_POLICY_REQUIRED';end if;
  return pothead_private.menu_v2_customer_tax_calculate(policy,p_payload);
 end if;
 return jsonb_build_object('dropId',p_drop,'revision',p_revision,'policy',policy,'locked',frozen,'publishReady',coalesce(t.mode='fictional_no_tax',false),'previewOnly',true);
end $$;
create function public.pothead_preview_menu_v2_customer_tax(p_action text,p_drop uuid,p_revision integer,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_tax_owner(p_action,p_drop,p_revision,p_payload);$$;
revoke all on function pothead_private.menu_v2_customer_tax_calculate(jsonb,jsonb),pothead_private.menu_v2_customer_tax_owner(text,uuid,integer,jsonb),public.pothead_preview_menu_v2_customer_tax(text,uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_tax_owner(text,uuid,integer,jsonb),public.pothead_preview_menu_v2_customer_tax(text,uuid,integer,jsonb) to authenticated;
create or replace function pothead_private.menu_v2_customer_publication_owner(p_action text,p_drop uuid,p_revision integer) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare d pothead_private.drops%rowtype;p pothead_private.menu_v2_customer_publications%rowtype;latest_revision integer;plan_ready boolean;used boolean;enabled boolean;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or p_action is null or p_action not in ('read','publish','close') or (p_action='publish' and (p_revision is null or p_revision<1)) or (p_action<>'publish' and p_revision is not null) then raise exception 'PH_INVALID_CUSTOMER_PUBLICATION';end if;
 select * into d from pothead_private.drops where id=p_drop for update;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 if p_action='publish' then
  if not exists(select 1 from pothead_private.menu_v2_customer_tax_policies where drop_id=p_drop and revision=p_revision and mode='fictional_no_tax') then raise exception 'PH_V2_TAX_POLICY_REQUIRED';end if;
  perform pothead_private.menu_v2_customer_publish(p_drop,p_revision);
 elsif p_action='close' then
  if not pothead_private.menu_v2_customer_close(p_drop) then raise exception 'PH_INVALID_CUSTOMER_PUBLICATION';end if;
 end if;
 select * into p from pothead_private.menu_v2_customer_publications where drop_id=p_drop;
 select max(s.revision) into latest_revision from pothead_private.menu_v2_drop_snapshots s where s.drop_id=p_drop;
 select exists(select 1 from pothead_private.menu_v2_stock_plans s where s.drop_id=p_drop and s.revision=latest_revision and (s.budget->>'potato')::integer>0) into plan_ready;
 select exists(select 1 from pothead_private.menu_v2_stock_holds where drop_id=p_drop) or exists(select 1 from pothead_private.payment_holds where drop_id=p_drop) or exists(select 1 from pothead_private.orders where drop_id=p_drop) into used;
 select c.enabled into enabled from pothead_private.menu_v2_customer_control c where singleton;
 return jsonb_build_object('dropId',p_drop,'revision',coalesce(p.revision,latest_revision),'state',case when p.closed_at is not null then 'closed' when p.drop_id is not null then 'published' else 'unpublished' end,'publishedAt',p.published_at,'closedAt',p.closed_at,'planReady',plan_ready,'taxReady',exists(select 1 from pothead_private.menu_v2_customer_tax_policies where drop_id=p_drop and revision=coalesce(p.revision,latest_revision) and mode='fictional_no_tax'),'alreadyUsed',used,'creationEnabled',coalesce(enabled,false),'acceptingOrders',p.drop_id is not null and pothead_private.menu_v2_customer_availability(p_drop) is not null,'previewOnly',true);
end $$;

commit;
