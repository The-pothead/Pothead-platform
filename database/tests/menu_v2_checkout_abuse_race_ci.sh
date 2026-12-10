#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${PGHOST:-}" == 127.0.0.1 && "${PGUSER:-}" == postgres ]] || { echo "Disposable CI only"; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
sql(){ psql -X -qAt -d ph014_orders -v ON_ERROR_STOP=1 "$@"; }
# Run the race away from a window boundary, using only dedicated fixture keys.
sql <<'SQL'
select pg_sleep(case when mod(floor(extract(epoch from clock_timestamp()))::bigint,600)>570 then (601-mod(floor(extract(epoch from clock_timestamp()))::bigint,600))::double precision else 0 end);
update pothead_private.preview_gate set enabled=true;
SQL
window=$(sql -c "select floor(extract(epoch from clock_timestamp())/600)::bigint")
pids=()
for i in $(seq 1 16); do
 (sql -c "set role service_role; select public.pothead_preview_menu_v2_checkout_rate_take(repeat('f',64),'issue')" >"$work/issue-$i") &
 pids+=("$!")
done
failed=0
for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
[[ $failed == 0 ]] || { echo "rate race RPC failed"; exit 1; }
[[ $(grep -hxc 't' "$work"/issue-* | awk '{s+=$1} END {print s}') == 12 ]]
[[ $(grep -hxc 'f' "$work"/issue-* | awk '{s+=$1} END {print s}') == 4 ]]
[[ $(sql -c "select floor(extract(epoch from clock_timestamp())/600)::bigint") == "$window" ]]
[[ $(sql -c "select used from pothead_private.menu_v2_checkout_rate_budget where window_id=$window and network_digest=repeat('f',64) and action='issue'") == 12 ]]
[[ $(sql -c "set role service_role; select public.pothead_preview_menu_v2_checkout_rate_take(repeat('e',64),'issue')") == t ]]
sql -c "delete from pothead_private.menu_v2_checkout_rate_budget where network_digest in (repeat('e',64),repeat('f',64))"
echo 'PH-053H PASS: 16 simultaneous requests admit exactly 12, independent network remains eligible'
