#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${PGHOST:-}" == 127.0.0.1 && "${PGUSER:-}" == postgres ]] || { echo "Disposable CI only"; exit 1; }
db=ph014_orders
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
sql(){ psql -X -qAt -d "$db" -v ON_ERROR_STOP=1 "$@"; }
sql <<'SQL'
begin;
\i database/tests/menu_v2_stock_fixture.sql
commit;
SQL
drop=52000000-0000-4000-8000-000000000001
slot=$(sql -v drop="$drop" <<'SQL'
select id from pothead_private.pickup_slots where drop_id=:'drop'::uuid order by starts_at limit 1;
SQL
)
reserve(){
 sql -v id="53000000-0000-4000-8000-00000000000$1" -v drop="$drop" -v slot="$slot" >"$2" 2>&1 <<'SQL'
begin;
select pothead_private.menu_v2_hold_stock(:'id'::uuid,:'drop'::uuid,1,:'slot'::uuid,'{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1}'::jsonb||jsonb_build_object('slot:'||:'slot',1));
select pg_sleep(0.5);
commit;
SQL
}
reserve 1 "$work/a" & a=$!
reserve 2 "$work/b" & b=$!
ra=0;rb=0;wait "$a" || ra=$?;wait "$b" || rb=$?
if [[ $ra == 0 && $rb != 0 ]];then grep -q PH_STOCK_SHORTAGE "$work/b"
elif [[ $rb == 0 && $ra != 0 ]];then grep -q PH_STOCK_SHORTAGE "$work/a"
else cat "$work/a" "$work/b";exit 1;fi
sql <<'SQL'
do $$ begin
 if (select count(*) from pothead_private.menu_v2_stock_holds where drop_id='52000000-0000-4000-8000-000000000001' and state='held')<>1 then raise exception 'V2 race cardinality mismatch';end if;
 if (select sum((demand->>'ingredient:mac_and_cheese')::int) from pothead_private.menu_v2_stock_holds where drop_id='52000000-0000-4000-8000-000000000001' and state='held')<>176 then raise exception 'V2 race demand mismatch';end if;
end $$;
SQL
echo 'PH-050M3 PASS: concurrent V2 holds cannot oversell prepared shared ingredients'
