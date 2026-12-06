#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${PGHOST:-}" == 127.0.0.1 ]] || { echo "Disposable CI only"; exit 1; }
db=ph014_orders
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
claims='{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}'
cart='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]'
# Earlier independent races create legacy allocations. Resolve only in disposable CI.
psql -X -qAt -d "$db" -v ON_ERROR_STOP=1 -v claims="$claims" <<'SQL'
begin;
insert into pothead_private.preview_gate(enabled) values(true);
set local role authenticated;
select set_config('request.jwt.claims',:'claims',true);
do $$
declare o uuid; d uuid; template uuid:='40000000-0000-4000-8000-000000000004'; a text:=to_char((now() at time zone 'America/Chicago')-interval '1 day','YYYY-MM-DD"T"HH24:MI'); b text:=to_char((now() at time zone 'America/Chicago')+interval '2 days','YYYY-MM-DD"T"HH24:MI'); s text:=to_char((now() at time zone 'America/Chicago')+interval '3 days','YYYY-MM-DD"T"HH24:MI'); e text:=to_char((now() at time zone 'America/Chicago')+interval '3 days 100 minutes','YYYY-MM-DD"T"HH24:MI');
begin
 for o in select (value->>'id')::uuid from jsonb_array_elements(public.pothead_preview_queue()) where value->>'status'='confirmed' loop perform public.pothead_preview_transition(o,'cancelled'); end loop;
 perform public.pothead_preview_stock_move(gen_random_uuid(),'20000000-0000-4000-8000-000000000001','purchase',1,'kg',1000,'CI stock race');
 perform public.pothead_preview_stock_move(gen_random_uuid(),'20000000-0000-4000-8000-000000000002','purchase',1,'each',50,'CI last container');
 perform public.pothead_preview_enable_stock();
 foreach d in array array['41000000-0000-4000-8000-000000000001'::uuid,'41000000-0000-4000-8000-000000000002'::uuid] loop
  perform public.pothead_preview_create_drop(d,template,'CI stock race',25,20,5,a,b,s,e);
  perform public.pothead_preview_drop_status(d,'published');
 end loop;
end $$;
commit;
SQL
run_order(){
 local n="$1" out="$2"
 psql -X -qAt -d "$db" -v ON_ERROR_STOP=1 -v claims="$claims" -v drop="41000000-0000-4000-8000-00000000000$n" -v key="61000000-0000-4000-8000-00000000000$n" -v cart="$cart" >"$out" 2>&1 <<'SQL'
begin;
set local role authenticated;
select set_config('request.jwt.claims',:'claims',true);
select public.pothead_preview_place(:'drop'::uuid,(select (value->'slots'->0->>'id')::uuid from jsonb_array_elements(public.pothead_preview_catalog()) where value->>'id'=:'drop'),:'key'::uuid,:'cart'::jsonb);
select pg_sleep(1);
commit;
SQL
}
run_order 1 "$work/a" & a=$!
run_order 2 "$work/b" & b=$!
ra=0; rb=0; wait "$a" || ra=$?; wait "$b" || rb=$?
if [[ $ra == 0 && $rb != 0 ]]; then grep -q PH_STOCK_SHORTAGE "$work/b"; winner=1; loser=2
elif [[ $rb == 0 && $ra != 0 ]]; then grep -q PH_STOCK_SHORTAGE "$work/a"; winner=2; loser=1
else cat "$work/a" "$work/b"; exit 1; fi
echo 'PH-026 PASS: concurrent checkout across different drops cannot oversell shared packaging'
psql -X -qAt -d "$db" -v ON_ERROR_STOP=1 -v claims="$claims" -v winner="41000000-0000-4000-8000-00000000000$winner" -v loser="41000000-0000-4000-8000-00000000000$loser" -v key="61000000-0000-4000-8000-00000000000$loser" <<'SQL'
begin;
set local role authenticated;
select set_config('request.jwt.claims',:'claims',true);
select set_config('pothead.ci_winner',:'winner',true),set_config('pothead.ci_loser',:'loser',true),set_config('pothead.ci_retry',:'key',true);
do $$
declare w uuid:=current_setting('pothead.ci_winner')::uuid; l uuid:=current_setting('pothead.ci_loser')::uuid; k uuid:=current_setting('pothead.ci_retry')::uuid; o uuid; s uuid; q jsonb; bal jsonb; c jsonb:='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]'; r jsonb;
begin
 q:=public.pothead_preview_kitchen(w,null,'all',0);
 if (q->>'queue_total')::int<>1 then raise exception 'winning order count'; end if;
 o:=(q->'queue'->0->>'id')::uuid;
 q:=public.pothead_preview_kitchen(l,null,'all',0);
 if (q->>'queue_total')::int<>0 then raise exception 'failed order left a partial record'; end if;
 select value into bal from jsonb_array_elements(public.pothead_preview_stock()->'items') where value->>'sku'='CI-PKG';
 if (bal->>'on_hand')::numeric<>1 or (bal->>'reserved')::numeric<>1 or (bal->>'available')::numeric<>0 then raise exception 'race reservation mismatch'; end if;
 perform public.pothead_preview_transition(o,'cancelled');
 perform public.pothead_preview_transition(o,'cancelled');
 select (value->'slots'->0->>'id')::uuid into s from jsonb_array_elements(public.pothead_preview_catalog()) where value->>'id'=l::text;
 r:=public.pothead_preview_place(l,s,k,c);
 if r<>public.pothead_preview_place(l,s,k,c) then raise exception 'retry not idempotent'; end if;
 o:=(r->>'order_id')::uuid;
 perform public.pothead_preview_transition(o,'preparing');
 perform public.pothead_preview_transition(o,'preparing');
 perform public.pothead_preview_transition(o,'ready');
 perform public.pothead_preview_transition(o,'collected');
 q:=public.pothead_preview_kitchen(l,null,'collected',0);
 if (q->>'queue_total')::int<>1 or not exists(select 1 from jsonb_array_elements(q->'production') where value->>'menu_item_id'='classic' and (value->>'collected')::int=1) then raise exception 'kitchen mismatch'; end if;
 q:=public.pothead_preview_finance(l,0);
 if (q->'sales'->>'collected_cents')::int<>1000 or (q->'costs'->>'estimated_booked_cost_cents')::int<>200 or (q->>'estimated_booked_contribution_cents')::int<>800 then raise exception 'financial reconciliation mismatch'; end if;
 q:=public.pothead_preview_finance(w,0);
 if (q->'sales'->>'booked_cents')::int<>0 or (q->'sales'->>'cancelled_cents')::int<>1000 then raise exception 'cancelled financial mismatch'; end if;
 select value into bal from jsonb_array_elements(public.pothead_preview_stock()->'items') where value->>'sku'='CI-PKG';
 if (bal->>'on_hand')::numeric<>0 or (bal->>'reserved')::numeric<>0 then raise exception 'final packaging mismatch'; end if;
 select value into bal from jsonb_array_elements(public.pothead_preview_stock()->'items') where value->>'sku'='CI-ING';
 if (bal->>'on_hand')::numeric<>850 or (bal->>'reserved')::numeric<>0 then raise exception 'final ingredient mismatch'; end if;
 raise notice 'PH-026 PASS: cancelled winner releases stock once; losing request retries once; kitchen, stock and financial totals reconcile';
end $$;
commit;
SQL
# Independently inspect the final audit ledger as database admin in CI.
psql -X -qAt -d "$db" -v ON_ERROR_STOP=1 <<'SQL'
do $$ begin
 if (select count(*) from pothead_private.stock_order_events where kind='reserve')<>4 or (select count(*) from pothead_private.stock_order_events where kind='release')<>2 or (select count(*) from pothead_private.stock_order_events where kind='consume')<>2 then raise exception 'order stock event cardinality mismatch'; end if;
 if exists(select 1 from pothead_private.orders o where o.drop_id in ('41000000-0000-4000-8000-000000000001','41000000-0000-4000-8000-000000000002') and (select coalesce(sum(l.quantity_potatoes),0) from pothead_private.order_lines l where l.order_id=o.id)<>o.quantity_potatoes) then raise exception 'line quantity mismatch'; end if;
 raise notice 'PH-026 PASS: exact stock audit event cardinality; no duplicate reservation or consumption';
end $$;
SQL
