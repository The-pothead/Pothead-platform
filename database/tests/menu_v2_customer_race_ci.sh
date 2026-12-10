#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${PGHOST:-}" == 127.0.0.1 && "${PGUSER:-}" == postgres ]] || { echo "Disposable CI only"; exit 1; }
db=ph014_orders
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
sql(){ psql -X -qAt -d "$db" -v ON_ERROR_STOP=1 "$@"; }
drop=66000000-0000-4000-8000-000000000001
# Distinct dedicated draft, never reuse the persistent rehearsal race fixture.
sed "s/52000000-0000-4000-8000-000000000001/$drop/g" database/tests/menu_v2_stock_fixture.sql >"$work/fixture.sql"
{
 echo 'begin;'
 cat "$work/fixture.sql"
 echo "update pothead_private.drops set sales_open_at=clock_timestamp()-interval '1 hour' where id='$drop';"
 echo 'update pothead_private.menu_v2_customer_control set enabled=true;'
 echo "select pothead_private.menu_v2_customer_publish('$drop',1);"
 echo "select pothead_private.menu_v2_customer_session_issue('66000000-0000-4000-8000-000000000011',repeat('a',64),floor(extract(epoch from clock_timestamp()))::bigint);"
 echo "select pothead_private.menu_v2_customer_session_issue('66000000-0000-4000-8000-000000000012',repeat('b',64),floor(extract(epoch from clock_timestamp()))::bigint);"
 echo 'commit;'
} | sql
slot=$(sql -v drop="$drop" <<'SQL'
select id from pothead_private.pickup_slots where drop_id=:'drop'::uuid order by starts_at limit 1;
SQL
)
reserve(){
 sql -v session="66000000-0000-4000-8000-00000000001$1" -v id="66000000-0000-4000-8000-00000000002$1" -v proof="$2" -v drop="$drop" -v slot="$slot" >"$3" 2>&1 <<'SQL'
begin;
select pothead_private.menu_v2_customer_reserve(:'session'::uuid,repeat(:'proof',64),:'id'::uuid,:'drop'::uuid,1,:'slot'::uuid,
 jsonb_build_object('dropId',:'drop','version',:'drop'||':1','potatoes','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb,'extras','{}'::jsonb),
 '{"jumboPotatoes":1,"subtotalCents":1348,"containers":1,"dessertServings":0,"lines":[{"recipeKey":"build_your_own"}],"demand":{"butter":8,"mac_and_cheese":88},"beverages":{"bottled_water":1},"sideServings":{"side_mac_and_cheese":1,"side_chips":1}}'::jsonb,
 jsonb_build_object('version',:'drop'||':1','previewOnly',true,'jumboPotatoes',1,'subtotalCents',1348,'separateContainers',1,'tickets','[{"recipeKey":"build_your_own","notes":"fixture"}]'::jsonb),
 '{"potato":1,"recipe:build_your_own":1,"ingredient:butter":16,"ingredient:mac_and_cheese":176,"container":1,"side:side_chips":1,"drink:bottled_water":1}'::jsonb||jsonb_build_object('slot:'||:'slot',1));
select pg_sleep(0.5);
commit;
SQL
}
reserve 1 a "$work/a" & a=$!
reserve 2 b "$work/b" & b=$!
ra=0;rb=0;wait "$a" || ra=$?;wait "$b" || rb=$?
if [[ $ra == 0 && $rb != 0 ]];then grep -q PH_STOCK_SHORTAGE "$work/b" || { cat "$work/b";exit 1; }
elif [[ $rb == 0 && $ra != 0 ]];then grep -q PH_STOCK_SHORTAGE "$work/a" || { cat "$work/a";exit 1; }
else cat "$work/a" "$work/b";exit 1;fi
sql <<'SQL'
do $$ begin
 if (select count(*) from pothead_private.menu_v2_customer_allocations where drop_id='66000000-0000-4000-8000-000000000001' and state='held')<>1 then raise exception 'customer race allocation cardinality mismatch';end if;
 if (select count(*) from pothead_private.menu_v2_customer_reservations r join pothead_private.menu_v2_customer_allocations a on a.id=r.id where a.drop_id='66000000-0000-4000-8000-000000000001')<>1 then raise exception 'customer race reservation cardinality mismatch';end if;
 if (select sum((demand->>'ingredient:mac_and_cheese')::int) from pothead_private.menu_v2_customer_allocations where drop_id='66000000-0000-4000-8000-000000000001' and state='held')<>176 then raise exception 'customer race demand mismatch';end if;
end $$;
update pothead_private.menu_v2_customer_control set enabled=false;
SQL
echo 'PH-051C PASS: concurrent customer reservations cannot oversell prepared stock'
