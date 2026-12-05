\set ON_ERROR_STOP on
begin;
do $$
declare
 d uuid:='40000000-0000-4000-8000-000000000004'; s uuid:='50000000-0000-4000-8000-000000000004';
 k uuid:=gen_random_uuid(); res jsonb; retry jsonb; oid uuid; second_id uuid;
 lines jsonb:='[{"menu_id":"classic","quantity":2,"quoted_price_cents":1000},{"menu_id":"hotbox","quantity":1,"quoted_price_cents":1200}]';
 v jsonb; r text; target text;
begin
 foreach r in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(r,'pothead_private.place_demo_order(uuid,uuid,uuid,jsonb)','EXECUTE') or has_function_privilege(r,'pothead_private.transition_demo_order(uuid,text)','EXECUTE') then raise exception 'unexpected function grant'; end if;
   if has_table_privilege(r,'pothead_private.order_inventory_requirements','SELECT') or has_table_privilege(r,'pothead_private.order_status_events','SELECT') then raise exception 'unexpected table grant'; end if;
 end loop;
 raise notice 'PH-014 PASS: transaction functions and new tables private';
 for v in select value from jsonb_array_elements('[null,{},[],[{}],[{"menu_id":"classic","quantity":5,"quoted_price_cents":1000}],[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000,"extra":true}],[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000},{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}],[{"menu_id":"classic","quantity":4,"quoted_price_cents":1000},{"menu_id":"hotbox","quantity":1,"quoted_price_cents":1200}]]') loop
   begin perform pothead_private.place_demo_order(d,s,gen_random_uuid(),v); raise exception 'invalid cart accepted'; exception when raise_exception then if sqlerrm<>'PH_INVALID_CART' then raise; end if; end;
 end loop;
 begin perform pothead_private.place_demo_order(d,'50000000-0000-4000-8000-000000000005',gen_random_uuid(),lines); raise exception 'cross-drop slot accepted'; exception when raise_exception then if sqlerrm<>'PH_INVALID_SLOT' then raise; end if; end;
 begin perform pothead_private.place_demo_order('40000000-0000-4000-8000-000000000005','50000000-0000-4000-8000-000000000005',gen_random_uuid(),lines); raise exception 'closed drop accepted'; exception when raise_exception then if sqlerrm<>'PH_DROP_CLOSED' then raise; end if; end;
 begin perform pothead_private.place_demo_order(d,s,gen_random_uuid(),'[{"menu_id":"classic","quantity":1,"quoted_price_cents":999}]'); raise exception 'stale price accepted'; exception when raise_exception then if sqlerrm<>'PH_STALE_PRICE' then raise; end if; end;
 if exists(select 1 from pothead_private.orders) then raise exception 'rejected order persisted'; end if;
 raise notice 'PH-014 PASS: invalid cart, closed drop, wrong slot and stale price rejected atomically';
 res:=pothead_private.place_demo_order(d,s,k,lines);
 oid:=(res->>'order_id')::uuid;
 if (res->>'quantity')::integer<>3 or (res->>'subtotal_cents')::bigint<>3200 then raise exception 'server total mismatch'; end if;
 retry:=pothead_private.place_demo_order(d,s,k,jsonb_build_array(lines->1,lines->0));
 if res<>retry or (select count(*) from pothead_private.orders)<>1 then raise exception 'idempotency mismatch'; end if;
 begin perform pothead_private.place_demo_order(d,s,k,'[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]'); raise exception 'conflicting retry accepted'; exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise; end if; end;
 if (select sum(line_subtotal_cents) from pothead_private.order_lines where order_id=oid)<>3200 or
    (select quantity_base from pothead_private.order_inventory_requirements where order_id=oid and unit_snapshot='g') is distinct from 500::numeric or
    (select quantity_base from pothead_private.order_inventory_requirements where order_id=oid and unit_snapshot='each') is distinct from 3::numeric then raise exception 'snapshot mismatch'; end if;
 raise notice 'PH-014 PASS: server integer totals, canonical replay, conflicting retry and ingredient/packaging snapshots';
 begin perform pothead_private.transition_demo_order(oid,'cancelled'); raise exception 'unauthorized mutation accepted'; exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise; end if; end;
 perform set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000000012"}',true);
 begin perform pothead_private.transition_demo_order(oid,'cancelled'); raise exception 'nonowner mutation accepted'; exception when raise_exception then if sqlerrm<>'PH_OWNER_REQUIRED' then raise; end if; end;
 perform set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}',true);
 begin perform pothead_private.transition_demo_order(oid,'ready'); raise exception 'state skip accepted'; exception when raise_exception then if sqlerrm<>'PH_INVALID_TRANSITION' then raise; end if; end;
 perform pothead_private.transition_demo_order(oid,'cancelled');
 perform pothead_private.transition_demo_order(oid,'cancelled');
 if (select count(*) from pothead_private.order_status_events where order_id=oid)<>2 or exists(select 1 from pothead_private.order_inventory_requirements where order_id=oid and state<>'released') then raise exception 'cancellation replay mismatch'; end if;
 raise notice 'PH-014 PASS: owner-only mutation, cancellation once, requirement release';
 second_id:=(pothead_private.place_demo_order(d,s,gen_random_uuid(),lines)->>'order_id')::uuid;
 foreach target in array array['preparing','ready','collected'] loop perform pothead_private.transition_demo_order(second_id,target); end loop;
 if exists(select 1 from pothead_private.order_inventory_requirements where order_id=second_id and state<>'used') then raise exception 'requirements not marked used'; end if;
 begin perform pothead_private.transition_demo_order(second_id,'cancelled'); raise exception 'late cancellation accepted'; exception when raise_exception then if sqlerrm<>'PH_INVALID_TRANSITION' then raise; end if; end;
 raise notice 'PH-014 PASS: sequential fulfillment, no capacity release after preparation';
end $$;
rollback;
