-- PH-051C: atomic checkout-session owned stock reservations.
-- Private only. No payment initiation, expiry release, or public RPC.
begin;
create table pothead_private.menu_v2_customer_reservations(
 id uuid primary key references pothead_private.menu_v2_customer_allocations(id),
 request jsonb not null,quote jsonb not null,kitchen jsonb not null,
 subtotal_cents bigint not null check(subtotal_cents between 0 and 100000000),
 created_at timestamptz not null default clock_timestamp()
);
alter table pothead_private.menu_v2_customer_reservations enable row level security;
revoke all on pothead_private.menu_v2_customer_reservations from public,anon,authenticated,service_role;
-- A session may have only one unresolved reservation. Paid/closed capacity stays allocated.
create unique index menu_v2_customer_one_hold on pothead_private.menu_v2_customer_allocations(session_id) where state='held';

-- Do not let legacy operations edit pickup slots after the V2 publication claims them.
create function pothead_private.menu_v2_customer_freeze_slot() returns trigger
language plpgsql volatile security definer set search_path='' as $$
begin
 if tg_op<>'INSERT' then
  perform 1 from pothead_private.drops where id=old.drop_id for update;
  if exists(select 1 from pothead_private.menu_v2_customer_publications where drop_id=old.drop_id) then raise exception 'PH_V2_CUSTOMER_DROP';end if;
 end if;
 if tg_op<>'DELETE' then
  perform 1 from pothead_private.drops where id=new.drop_id for update;
  if exists(select 1 from pothead_private.menu_v2_customer_publications where drop_id=new.drop_id) then raise exception 'PH_V2_CUSTOMER_DROP';end if;
  return new;
 end if;
 return old;
end $$;
create trigger menu_v2_customer_freeze_slot before insert or update or delete on pothead_private.pickup_slots for each row execute function pothead_private.menu_v2_customer_freeze_slot();

-- Only trusted server-generated quote/kitchen/demand. No raw browser totals.
-- Same-ID retries return the original allocation; all new capacity decisions happen under the drop lock.
create function pothead_private.menu_v2_customer_reserve(p_session uuid,p_digest text,p_id uuid,p_drop uuid,p_revision integer,p_slot uuid,p_request jsonb,p_quote jsonb,p_kitchen jsonb,p_demand jsonb) returns jsonb
language plpgsql volatile set search_path='' as $$
declare old pothead_private.menu_v2_customer_reservations%rowtype;a pothead_private.menu_v2_customer_allocations%rowtype;s pothead_private.menu_v2_drop_snapshots%rowtype;d pothead_private.drops%rowtype;p pothead_private.menu_v2_customer_publications%rowtype;ps pothead_private.pickup_slots%rowtype;plan jsonb;derived jsonb;v record;qty integer;ver text;subtotal bigint;used bigint;n timestamptz;
begin
 if p_session is null or p_digest is null or p_id is null or p_drop is null or p_revision is null or p_revision<1 or p_slot is null or
    jsonb_typeof(p_request) is distinct from 'object' or jsonb_typeof(p_quote) is distinct from 'object' or jsonb_typeof(p_kitchen) is distinct from 'object' or jsonb_typeof(p_demand) is distinct from 'object' or
    octet_length(p_request::text)>24576 or octet_length(p_quote::text)>131072 or octet_length(p_kitchen::text)>131072 or octet_length(p_demand::text)>12000 then raise exception 'PH_INVALID_CUSTOMER_RESERVATION';end if;
 -- Session lock also serializes revocation, and the globally unique ID lock fences cross-drop reuse.
 perform pg_advisory_xact_lock(hashtextextended('pothead-v2-checkout:'||p_session::text,0));
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,506066));
 select * into d from pothead_private.drops where id=p_drop for update;
 n:=clock_timestamp();
 if not exists(select 1 from pothead_private.menu_v2_customer_sessions where id=p_session and digest=p_digest and revoked_at is null and issued_epoch<=floor(extract(epoch from n)) and expires_epoch>floor(extract(epoch from n))) then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 select * into a from pothead_private.menu_v2_customer_allocations where id=p_id;
 if found then
  if a.session_id<>p_session then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
  select * into strict old from pothead_private.menu_v2_customer_reservations where id=p_id;
  if a.drop_id<>p_drop or a.revision<>p_revision or a.slot_id<>p_slot or a.demand is distinct from p_demand or old.request is distinct from p_request or old.quote is distinct from p_quote or old.kitchen is distinct from p_kitchen then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return jsonb_build_object('id',a.id,'state',a.state,'subtotalCents',old.subtotal_cents,'revision',a.revision,'slotId',a.slot_id);
 end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_control where enabled) then raise exception 'PH_V2_CUSTOMER_DISABLED';end if;
 if d.id is null or d.status<>'draft' or d.sales_open_at>n or d.sales_close_at<=n+interval '35 minutes' or not exists(select 1 from pothead_private.locations where id=d.location_id and active) then raise exception 'PH_DROP_CLOSED';end if;
 select * into p from pothead_private.menu_v2_customer_publications where drop_id=p_drop and closed_at is null;
 if not found or p.revision<>p_revision then raise exception 'PH_MENU_V2_CONFLICT';end if;
 select * into ps from pothead_private.pickup_slots where id=p_slot and drop_id=p_drop and starts_at>n+interval '35 minutes';
 if not found then raise exception 'PH_INVALID_SLOT';end if;
 if exists(select 1 from pothead_private.menu_v2_customer_allocations where session_id=p_session and state='held') then raise exception 'PH_CHECKOUT_ALREADY_HELD';end if;
 -- A new hold needs enough remaining session lifetime to finish the payment window.
 if not exists(select 1 from pothead_private.menu_v2_customer_sessions where id=p_session and expires_epoch>floor(extract(epoch from n))+2100) then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 select * into strict s from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop and revision=p_revision;
 select budget into strict plan from pothead_private.menu_v2_stock_plans where drop_id=p_drop and revision=p_revision;
 ver:=p_drop::text||':'||p_revision::text;
 if p_request->>'dropId' is distinct from p_drop::text or p_request->>'version' is distinct from ver or p_kitchen->>'version' is distinct from ver or p_kitchen->'previewOnly' is distinct from 'true'::jsonb or
    not pothead_private.menu_v2_int(p_quote->'jumboPotatoes',1,4) or not pothead_private.menu_v2_int(p_quote->'subtotalCents',0,100000000) or
    not pothead_private.menu_v2_int(p_quote->'containers',0,100000000) or not pothead_private.menu_v2_int(p_quote->'dessertServings',0,4) or
    jsonb_typeof(p_request->'potatoes') is distinct from 'array' or jsonb_typeof(p_quote->'lines') is distinct from 'array' or jsonb_typeof(p_kitchen->'tickets') is distinct from 'array' or
    jsonb_typeof(p_quote->'demand') is distinct from 'object' or jsonb_typeof(p_quote->'beverages') is distinct from 'object' or jsonb_typeof(p_quote->'sideServings') is distinct from 'object' then raise exception 'PH_INVALID_CUSTOMER_RESERVATION';end if;
 qty:=(p_quote->>'jumboPotatoes')::integer;subtotal:=(p_quote->>'subtotalCents')::bigint;
 if jsonb_array_length(p_quote->'lines')<>qty or jsonb_array_length(p_request->'potatoes')<>qty or jsonb_array_length(p_kitchen->'tickets')<>qty or
    p_kitchen->'jumboPotatoes' is distinct from to_jsonb(qty) or p_kitchen->'subtotalCents' is distinct from to_jsonb(subtotal) or p_kitchen->'separateContainers' is distinct from p_quote->'containers' then raise exception 'PH_INVALID_CUSTOMER_RESERVATION';end if;
 derived:=jsonb_build_object('potato',qty,'slot:'||p_slot::text,qty);
 for v in select value->>'recipeKey' as key,count(*) as n from jsonb_array_elements(p_quote->'lines') group by 1 loop
  if v.key is null or not(s.selection->'recipes' ? v.key) then raise exception 'PH_INVALID_CUSTOMER_RESERVATION';end if;
  derived:=derived||jsonb_build_object('recipe:'||v.key,v.n);
 end loop;
 for v in select * from jsonb_each(p_quote->'demand') loop
  if jsonb_typeof(v.value) is distinct from 'number' then raise exception 'PH_INVALID_CUSTOMER_RESERVATION';end if;
  if (v.value#>>'{}')::numeric*2 not between 1 and 100000000 or trunc((v.value#>>'{}')::numeric*2)<>(v.value#>>'{}')::numeric*2 then raise exception 'PH_INVALID_CUSTOMER_RESERVATION';end if;
  derived:=derived||jsonb_build_object('ingredient:'||v.key,((v.value#>>'{}')::numeric*2)::integer);
 end loop;
 for v in select * from jsonb_each(p_quote->'beverages') loop
  if not pothead_private.menu_v2_int(v.value,1,100000000) then raise exception 'PH_INVALID_CUSTOMER_RESERVATION';end if;
  derived:=derived||jsonb_build_object('drink:'||v.key,v.value);
 end loop;
 for v in select * from jsonb_each(p_quote->'sideServings') loop
  if not pothead_private.menu_v2_int(v.value,1,100000000) or not(s.selection->'sides' ? v.key) then raise exception 'PH_INVALID_CUSTOMER_RESERVATION';end if;
  if s.catalog->('side:'||v.key)->'payload'->'ingredient'='null'::jsonb then derived:=derived||jsonb_build_object('side:'||v.key,v.value);end if;
 end loop;
 if (p_quote->>'dessertServings')::integer>0 then derived:=derived||jsonb_build_object('dessert',p_quote->'dessertServings');end if;
 if (p_quote->>'containers')::integer>0 then derived:=derived||jsonb_build_object('container',p_quote->'containers');end if;
 if derived is distinct from p_demand then raise exception 'PH_INVALID_CUSTOMER_RESERVATION';end if;

 for v in select * from jsonb_each(derived) loop
  if not(plan?v.key) or not pothead_private.menu_v2_int(v.value,1,100000000) then raise exception 'PH_INVALID_CUSTOMER_RESERVATION';end if;
  select coalesce(sum((ca.demand->>v.key)::bigint),0) into used from pothead_private.menu_v2_customer_allocations ca where ca.drop_id=p_drop and ca.revision=p_revision and ca.state in ('held','consumed');
  if used+(v.value#>>'{}')::bigint>(plan->>v.key)::bigint then raise exception 'PH_STOCK_SHORTAGE';end if;
 end loop;
 insert into pothead_private.menu_v2_customer_allocations(id,session_id,drop_id,revision,slot_id,demand) values(p_id,p_session,p_drop,p_revision,p_slot,derived);
 insert into pothead_private.menu_v2_customer_reservations(id,request,quote,kitchen,subtotal_cents) values(p_id,p_request,p_quote,p_kitchen,subtotal);
 return jsonb_build_object('id',p_id,'state','held','subtotalCents',subtotal,'revision',p_revision,'slotId',p_slot);
end $$;

-- No customer-supplied session ID by itself authorizes disclosure. Return only minimal state.
create function pothead_private.menu_v2_customer_reservation_status(p_session uuid,p_digest text,p_id uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',a.id,'state',a.state,'subtotalCents',r.subtotal_cents,'revision',a.revision,'slotId',a.slot_id)
 from pothead_private.menu_v2_customer_allocations a join pothead_private.menu_v2_customer_reservations r on r.id=a.id
 where a.id=p_id and a.session_id=p_session and pothead_private.menu_v2_customer_session_read(p_session,p_digest) is not null;
$$;
revoke all on function pothead_private.menu_v2_customer_freeze_slot(),pothead_private.menu_v2_customer_reserve(uuid,text,uuid,uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb),pothead_private.menu_v2_customer_reservation_status(uuid,text,uuid) from public,anon,authenticated,service_role;
commit;
