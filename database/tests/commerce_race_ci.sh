#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${PGHOST:-}" == 127.0.0.1 && "${PGUSER:-}" == postgres ]] || { echo "Disposable CI only"; exit 1; }
db=ph014_orders
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
claims='{"role":"authenticated","is_anonymous":false,"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000000011"}'
cart='[{"menu_id":"classic","quantity":1,"quoted_price_cents":1000}]'
sql(){ psql -X -qAt -d "$db" -v ON_ERROR_STOP=1 "$@"; }
# Existing PH-026 fixture leaves zero containers. Add exactly one for the paid race.
sql <<'SQL'
begin;
update pothead_private.commerce_control set checkout_enabled=true,worker_enabled=true,refund_approval_enabled=true;
insert into pothead_private.stock_movements(id,inventory_item_id,kind,quantity_base,purchase_cost_cents,note,actor_user_id) values(gen_random_uuid(),'20000000-0000-4000-8000-000000000002','purchase',1,50,'CI paid race','00000000-0000-4000-8000-000000000001');
do $$ declare b record;begin
 select * into b from pothead_private.stock_balance('20000000-0000-4000-8000-000000000002');
 if b.on_hand<>1 or b.reserved<>0 then raise exception 'unexpected paid race starting inventory';end if;
end $$;
commit;
SQL
reserve(){
 local n="$1" out="$2"
 sql -v claims="$claims" -v drop="41000000-0000-4000-8000-00000000000$n" -v key="62000000-0000-4000-8000-00000000000$n" -v cart="$cart" >"$out" 2>&1 <<'SQL'
begin;
set local role authenticated;
select set_config('request.jwt.claims',:'claims',true);
select public.pothead_preview_checkout_reserve(:'drop'::uuid,(select (value->'slots'->0->>'id')::uuid from jsonb_array_elements(public.pothead_preview_catalog()) where value->>'id'=:'drop'),:'key'::uuid,:'cart'::jsonb);
select pg_sleep(0.5);
commit;
SQL
}
reserve 1 "$work/a" & a=$!
reserve 2 "$work/b" & b=$!
ra=0;rb=0;wait "$a" || ra=$?;wait "$b" || rb=$?
if [[ $ra == 0 && $rb != 0 ]]; then grep -q PH_STOCK_SHORTAGE "$work/b";winner=1
elif [[ $rb == 0 && $ra != 0 ]]; then grep -q PH_STOCK_SHORTAGE "$work/a";winner=2
else cat "$work/a" "$work/b";exit 1;fi
key="62000000-0000-4000-8000-00000000000$winner"
sql -v key="$key" <<'SQL'
begin;
select set_config('pothead.ci_hold',:'key',true);
do $$ declare k uuid:=current_setting('pothead.ci_hold')::uuid;b record;begin
 if (select count(*) from pothead_private.payment_holds)<>1 then raise exception 'paid reservation cardinality mismatch';end if;
 select * into b from pothead_private.stock_balance('20000000-0000-4000-8000-000000000002');
 if b.on_hand<>1 or b.reserved<>1 then raise exception 'paid race stock mismatch';end if;
 perform pothead_private.payment_begin_create(k);
 perform pothead_private.payment_attach_session(k,'cs_test_race');
end $$;
commit;
SQL
echo 'PH-033F4 PASS: concurrent paid reservations cannot oversell shared stock'
# Two distinct events and transactions observe the same payment concurrently.
observe(){
 sql -v key="$key" -v event="$1" >"$2" 2>&1 <<'SQL'
begin;
select set_config('pothead.ci_hold',:'key',true),set_config('pothead.ci_event',:'event',true);
do $$ declare k uuid:=current_setting('pothead.ci_hold')::uuid;h pothead_private.payment_holds%rowtype;f jsonb;r jsonb;begin
 select * into strict h from pothead_private.payment_holds where id=k;
 f:=jsonb_build_object('id','cs_test_race','livemode',false,'mode','payment','status','complete','payment_status','paid','currency','usd','amount_subtotal',h.subtotal_cents,'amount_total',h.subtotal_cents,'client_reference_id',k::text,'metadata',jsonb_build_object('reservation_id',k::text,'environment','pothead-test'),'expires_at',h.expires_epoch,'payment_intent','pi_race','total_details',jsonb_build_object('amount_tax',0,'amount_discount',0,'amount_shipping',0));
 r:=pothead_private.apply_test_payment_observation(k,current_setting('pothead.ci_event'),'cs_test_race',f);
 if r->>'decision' not in ('confirm_once','already_confirmed') then raise exception 'unexpected paid race result %',r;end if;
end $$;
select pg_sleep(0.5);
commit;
SQL
}
observe evt_race_a "$work/c" & a=$!
observe evt_race_b "$work/d" & b=$!
ra=0;rb=0;wait "$a" || ra=$?;wait "$b" || rb=$?
if [[ $ra != 0 || $rb != 0 ]];then cat "$work/c" "$work/d";exit 1;fi
sql -v key="$key" <<'SQL'
do $$ declare b record;o uuid;begin
 if (select count(*) from pothead_private.orders where mode='stripe_test')<>1 or (select count(*) from pothead_private.payment_observations where decision='confirm_once')<>1 or (select count(*) from pothead_private.payment_observations where decision='already_confirmed')<>1 then raise exception 'duplicate order conversion';end if;
 select id into strict o from pothead_private.orders where mode='stripe_test';
 if (select count(*) from pothead_private.stock_order_events where order_id=o and kind='reserve')<>2 then raise exception 'duplicate stock reservation';end if;
 select * into b from pothead_private.stock_balance('20000000-0000-4000-8000-000000000002');
 if b.on_hand<>1 or b.reserved<>1 then raise exception 'conversion stock mismatch';end if;
end $$;
SQL
echo 'PH-033F4 PASS: simultaneous payment observations create exactly one order and one set of stock reservations'
order=$(sql -c "select id from pothead_private.orders where mode='stripe_test'")
approve(){
 sql -v claims="$claims" -v order="$order" -v id="63000000-0000-4000-8000-00000000000$1" >"$2" 2>&1 <<'SQL'
begin;
set local role authenticated;
select set_config('request.jwt.claims',:'claims',true);
select public.pothead_preview_approve_refund(:'id'::uuid,:'order'::uuid,1000,true,'CI cancellation race');
select pg_sleep(0.5);
commit;
SQL
}
approve 1 "$work/e" & a=$!
approve 2 "$work/f" & b=$!
ra=0;rb=0;wait "$a" || ra=$?;wait "$b" || rb=$?
if [[ $ra == 0 && $rb != 0 ]];then grep -q PH_REFUND_REVIEW "$work/f"
elif [[ $rb == 0 && $ra != 0 ]];then grep -q PH_REFUND_REVIEW "$work/e"
else cat "$work/e" "$work/f";exit 1;fi
sql <<'SQL'
do $$ declare r pothead_private.refund_requests%rowtype;h pothead_private.payment_holds%rowtype;q jsonb;f jsonb;b record;begin
 select * into strict r from pothead_private.refund_requests;
 select * into strict h from pothead_private.payment_holds where converted_order_id=r.order_id;
 q:=pothead_private.begin_test_refund(r.id);
 f:=jsonb_build_object('object','refund','id','re_race','amount',1000,'currency','usd','payment_intent',q->>'paymentIntent','metadata',jsonb_build_object('refund_request_id',r.id::text,'environment','pothead-test'),'status','succeeded');
 if pothead_private.apply_test_refund(r.id,'evt_refund_race',f)->>'outcome'<>'succeeded' then raise exception 'refund failed';end if;
 if pothead_private.apply_test_refund(r.id,'evt_refund_race_again',f)->>'outcome'<>'already_applied' then raise exception 'refund replay mismatch';end if;
 q:=pothead_private.checkout_receipt(h.id)->'receipt';
 if q->>'status'<>'cancelled' or (q->>'netPaidCents')::int<>0 then raise exception 'cancelled receipt mismatch';end if;
 if (select count(*) from pothead_private.stock_order_events where order_id=r.order_id and kind='release')<>2 then raise exception 'duplicate release';end if;
 select * into b from pothead_private.stock_balance('20000000-0000-4000-8000-000000000002');
 if b.on_hand<>1 or b.reserved<>0 then raise exception 'cancelled stock mismatch';end if;
end $$;
SQL
echo 'PH-033F4 PASS: concurrent refund approvals serialize; duplicate refund observation cannot restore stock twice'
