#!/usr/bin/env bash
set -euo pipefail
db=ph014_orders
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cart='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]'
run_order(){
  local n="$1" key="$2" file="$3"
  psql -X -qAt -d "$db" -v ON_ERROR_STOP=1 -v drop="40000000-0000-4000-8000-00000000000$n" -v slot="50000000-0000-4000-8000-00000000000$n" -v key="$key" -v cart="$cart" >"$file" 2>&1 <<'SQL'
select pothead_private.place_demo_order(:'drop'::uuid,:'slot'::uuid,:'key'::uuid,:'cart'::jsonb);
SQL
}
# Force overlapping requests: first transaction holds the drop lock for one second.
for n in 1 2 3; do
  case "$n" in 1) expected=PH_CAPACITY_DROP;;2) expected=PH_CAPACITY_SLOT;;3) expected=PH_CAPACITY_ITEM;;esac
  (
    psql -X -qAt -d "$db" -v ON_ERROR_STOP=1 -v drop="40000000-0000-4000-8000-00000000000$n" -v slot="50000000-0000-4000-8000-00000000000$n" -v cart="$cart" >"$work/first" 2>&1 <<'SQL'
begin;
select pothead_private.place_demo_order(:'drop'::uuid,:'slot'::uuid,gen_random_uuid(),:'cart'::jsonb);
select pg_sleep(1);
commit;
SQL
  ) & a=$!
  # Race an independent client; either one can win.
  run_order "$n" "60000000-0000-4000-8000-00000000000$n" "$work/second" & b=$!
  ra=0; rb=0; wait "$a" || ra=$?; wait "$b" || rb=$?
  if [[ $ra == 0 && $rb != 0 ]]; then grep -q "$expected" "$work/second"
  elif [[ $rb == 0 && $ra != 0 ]]; then grep -q "$expected" "$work/first"
  else cat "$work/first" "$work/second"; exit 1; fi
  count=$(psql -X -qAt -d "$db" -v ON_ERROR_STOP=1 -c "select count(*) from pothead_private.orders where drop_id='40000000-0000-4000-8000-00000000000$n' and status<>'cancelled'")
  [[ "$count" == 1 ]]
  echo "PH-014 PASS: concurrent last potato $expected"
done
key=60000000-0000-4000-8000-000000000004
run_order 4 "$key" "$work/replay1" & a=$!
run_order 4 "$key" "$work/replay2" & b=$!
wait "$a"; wait "$b"
cmp "$work/replay1" "$work/replay2"
count=$(psql -X -qAt -d "$db" -v ON_ERROR_STOP=1 -c "select count(*) from pothead_private.orders where idempotency_key='$key'")
[[ "$count" == 1 ]]
echo 'PH-014 PASS: concurrent identical retries produce one order and one receipt'
