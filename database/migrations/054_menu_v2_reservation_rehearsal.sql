-- PH-050M3: private trusted-server reservation rehearsal, never callable by a browser.
begin;
create table pothead_private.menu_v2_order_rehearsals(
 id uuid primary key references pothead_private.menu_v2_stock_holds(id),
 drop_id uuid not null, revision integer not null, slot_id uuid not null,
 request jsonb not null, quote jsonb not null, kitchen jsonb not null,
 subtotal_cents bigint not null check(subtotal_cents>=0),
 created_at timestamptz not null default now(),
 foreign key(drop_id,revision) references pothead_private.menu_v2_drop_snapshots(drop_id,revision)
);
alter table pothead_private.menu_v2_order_rehearsals enable row level security;
revoke all on table pothead_private.menu_v2_order_rehearsals from public,anon,authenticated,service_role;

-- Only a future trusted server adapter may call this. The JSON quote and kitchen
-- projection are NOT an authorization boundary and must never come from a client.
-- Independent SQL demand reconstruction catches adapter mapping drift.
create function pothead_private.menu_v2_reserve_rehearsal(p_id uuid,p_drop uuid,p_revision integer,p_slot uuid,p_request jsonb,p_quote jsonb,p_kitchen jsonb,p_demand jsonb) returns jsonb
language plpgsql volatile set search_path='' as $$
declare old pothead_private.menu_v2_order_rehearsals%rowtype;s pothead_private.menu_v2_drop_snapshots%rowtype;h jsonb;derived jsonb;v record;qty integer;ver text;subtotal bigint;
begin
 if p_id is null or p_drop is null or p_revision is null or p_revision<1 or p_slot is null or
    jsonb_typeof(p_request) is distinct from 'object' or jsonb_typeof(p_quote) is distinct from 'object' or jsonb_typeof(p_kitchen) is distinct from 'object' or
    octet_length(p_request::text)>24576 or octet_length(p_quote::text)>131072 or octet_length(p_kitchen::text)>131072 then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
 perform 1 from pothead_private.drops where id=p_drop for update;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 select * into old from pothead_private.menu_v2_order_rehearsals where id=p_id;
 if found then
  if old.drop_id<>p_drop or old.revision<>p_revision or old.slot_id<>p_slot or old.request is distinct from p_request or old.quote is distinct from p_quote or old.kitchen is distinct from p_kitchen then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  h:=pothead_private.menu_v2_hold_stock(p_id,p_drop,p_revision,p_slot,p_demand);
  return jsonb_build_object('id',p_id,'state',h->>'state','subtotalCents',old.subtotal_cents,'revision',old.revision);
 end if;
 if exists(select 1 from pothead_private.menu_v2_stock_holds where id=p_id) then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
 select * into s from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop order by revision desc limit 1;
 if not found or s.revision<>p_revision then raise exception 'PH_MENU_V2_CONFLICT';end if;
 ver:=p_drop::text||':'||p_revision::text;
 if p_request->>'dropId' is distinct from p_drop::text or p_request->>'version' is distinct from ver or p_kitchen->>'version' is distinct from ver or p_kitchen->'previewOnly' is distinct from 'true'::jsonb or
    not pothead_private.menu_v2_int(p_quote->'jumboPotatoes',1,4) or not pothead_private.menu_v2_int(p_quote->'subtotalCents',0,100000000) or
    not pothead_private.menu_v2_int(p_quote->'containers',0,100000000) or not pothead_private.menu_v2_int(p_quote->'dessertServings',0,4) or
    jsonb_typeof(p_request->'potatoes') is distinct from 'array' or jsonb_typeof(p_quote->'lines') is distinct from 'array' or jsonb_typeof(p_kitchen->'tickets') is distinct from 'array' or
    jsonb_typeof(p_quote->'demand') is distinct from 'object' or jsonb_typeof(p_quote->'beverages') is distinct from 'object' or jsonb_typeof(p_quote->'sideServings') is distinct from 'object' then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
 qty:=(p_quote->>'jumboPotatoes')::integer;subtotal:=(p_quote->>'subtotalCents')::bigint;
 if jsonb_array_length(p_quote->'lines')<>qty or jsonb_array_length(p_request->'potatoes')<>qty or jsonb_array_length(p_kitchen->'tickets')<>qty or
    p_kitchen->'jumboPotatoes' is distinct from to_jsonb(qty) or p_kitchen->'subtotalCents' is distinct from to_jsonb(subtotal) or p_kitchen->'separateContainers' is distinct from p_quote->'containers' then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
 derived:=jsonb_build_object('potato',qty,'slot:'||p_slot::text,qty);
 for v in select value->>'recipeKey' as key,count(*) as n from jsonb_array_elements(p_quote->'lines') group by 1 loop
  if v.key is null or not(s.selection->'recipes' ? v.key) then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
  derived:=derived||jsonb_build_object('recipe:'||v.key,v.n);
 end loop;
 for v in select * from jsonb_each(p_quote->'demand') loop
  if jsonb_typeof(v.value) is distinct from 'number' then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
  if (v.value#>>'{}')::numeric*2 not between 1 and 100000000 or trunc((v.value#>>'{}')::numeric*2)<>(v.value#>>'{}')::numeric*2 then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
  derived:=derived||jsonb_build_object('ingredient:'||v.key,((v.value#>>'{}')::numeric*2)::integer);
 end loop;
 for v in select * from jsonb_each(p_quote->'beverages') loop
  if not pothead_private.menu_v2_int(v.value,1,100000000) then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
  derived:=derived||jsonb_build_object('drink:'||v.key,v.value);
 end loop;
 for v in select * from jsonb_each(p_quote->'sideServings') loop
  if not pothead_private.menu_v2_int(v.value,1,100000000) or not(s.selection->'sides' ? v.key) then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
  if s.catalog->('side:'||v.key)->'payload'->'ingredient'='null'::jsonb then derived:=derived||jsonb_build_object('side:'||v.key,v.value);end if;
 end loop;
 if (p_quote->>'dessertServings')::integer>0 then derived:=derived||jsonb_build_object('dessert',p_quote->'dessertServings');end if;
 if (p_quote->>'containers')::integer>0 then derived:=derived||jsonb_build_object('container',p_quote->'containers');end if;
 if derived is distinct from p_demand then raise exception 'PH_INVALID_V2_REHEARSAL';end if;
 h:=pothead_private.menu_v2_hold_stock(p_id,p_drop,p_revision,p_slot,derived);
 insert into pothead_private.menu_v2_order_rehearsals(id,drop_id,revision,slot_id,request,quote,kitchen,subtotal_cents) values(p_id,p_drop,p_revision,p_slot,p_request,p_quote,p_kitchen,subtotal);
 return jsonb_build_object('id',p_id,'state',h->>'state','subtotalCents',subtotal,'revision',p_revision);
end $$;
revoke all on function pothead_private.menu_v2_reserve_rehearsal(uuid,uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;
commit;
