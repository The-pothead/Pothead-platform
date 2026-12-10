-- PH-050M3: private sandbox outcome ledger. No actual order fulfillment.
begin;
create table pothead_private.menu_v2_payment_outcomes(
 reservation_id uuid primary key references pothead_private.menu_v2_payment_quotes(reservation_id),
 session_id text not null unique check(session_id ~ '^cs_test_[A-Za-z0-9]+$'),
 outcome text not null check(outcome in ('paid','expired_unpaid')),
 payment_intent text unique check(payment_intent ~ '^pi_[A-Za-z0-9]+$'),
 observed_at timestamptz not null default clock_timestamp(),
 check((outcome='paid')=(payment_intent is not null))
);
create table pothead_private.menu_v2_paid_rehearsals(
 reservation_id uuid primary key references pothead_private.menu_v2_payment_outcomes(reservation_id),
 drop_id uuid not null, revision integer not null, slot_id uuid not null,
 amounts jsonb not null, kitchen jsonb not null,
 confirmed_at timestamptz not null default clock_timestamp(),
 foreign key(drop_id,revision) references pothead_private.menu_v2_drop_snapshots(drop_id,revision),
 foreign key(slot_id,drop_id) references pothead_private.pickup_slots(id,drop_id)
);
alter table pothead_private.menu_v2_payment_outcomes enable row level security;
alter table pothead_private.menu_v2_paid_rehearsals enable row level security;
revoke all on pothead_private.menu_v2_payment_outcomes,pothead_private.menu_v2_paid_rehearsals from public,anon,authenticated,service_role;

-- Only a matching terminal expired/unpaid observation may unlock an attempted hold.
-- Paid rehearsals deliberately retain their held budget as consumed stock; they are
-- not live orders, and must never be treated as free capacity.
create or replace function pothead_private.menu_v2_payment_release_fence() returns trigger language plpgsql set search_path='' as $$
begin
 if old.state='held' and new.state='released' and exists(select 1 from pothead_private.menu_v2_payment_quotes where reservation_id=old.id and phase in ('creating','attached')) and not exists(select 1 from pothead_private.menu_v2_payment_outcomes where reservation_id=old.id and outcome='expired_unpaid') then raise exception 'PH_PAYMENT_REVIEW';end if;
 return new;
end $$;

-- Trusted server retrieval evidence only. No direct grants, no webhook/body trust.
-- SQL repeats the provider identity, amount and state checks before any mutation.
create function pothead_private.menu_v2_reconcile_payment(p_id uuid,p_drop uuid,p_facts jsonb) returns jsonb
language plpgsql volatile set search_path='' as $$
declare p pothead_private.menu_v2_payment_quotes%rowtype;r pothead_private.menu_v2_order_rehearsals%rowtype;h pothead_private.menu_v2_stock_holds%rowtype;o pothead_private.menu_v2_payment_outcomes%rowtype;decision text;intent text;sid text;
begin
 if p_id is null or p_drop is null or jsonb_typeof(p_facts) is distinct from 'object' or octet_length(p_facts::text)>8192 then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,505055));
 perform 1 from pothead_private.drops where id=p_drop for update;
 select * into r from pothead_private.menu_v2_order_rehearsals where id=p_id and drop_id=p_drop;
 if not found then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 select * into strict h from pothead_private.menu_v2_stock_holds where id=p_id;
 select * into p from pothead_private.menu_v2_payment_quotes where reservation_id=p_id;
 if not found or p.phase='unstarted' then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 sid:=p_facts->>'id';intent:=p_facts->>'payment_intent';
 if sid is null or sid !~ '^cs_test_[A-Za-z0-9]+$' or length(sid)>200 or (p.phase='attached' and p.session_id is distinct from sid) or
 p_facts->'livemode' is distinct from 'false'::jsonb or p_facts->>'mode' is distinct from 'payment' or
 p_facts->>'currency' is distinct from 'usd' or p_facts->>'client_reference_id' is distinct from p_id::text or
 p_facts->'metadata'->>'reservation_id' is distinct from p_id::text or p_facts->'metadata'->>'environment' is distinct from 'pothead-v2-test' or
 p_facts->'amount_subtotal' is distinct from p.amounts->'subtotalCents' or p_facts->'amount_total' is distinct from p.amounts->'totalCents' or
 p_facts->'expires_at' is distinct from to_jsonb(p.expires_epoch) or p_facts->'total_details'->'amount_tax' is distinct from p.amounts->'taxCents' or
 p_facts->'total_details'->'amount_discount' is distinct from '0'::jsonb or p_facts->'total_details'->'amount_shipping' is distinct from '0'::jsonb then
  return jsonb_build_object('id',p_id,'decision','manual_review');
 end if;
 if p_facts->>'status'='complete' and p_facts->>'payment_status'='paid' and intent ~ '^pi_[A-Za-z0-9]+$' and length(intent)<=200 then decision:='paid';
 elsif p_facts->>'status'='expired' and p_facts->>'payment_status'='unpaid' and p_facts->'payment_intent'='null'::jsonb then decision:='expired_unpaid';
 elsif p_facts->>'status' in ('open','complete') and p_facts->>'payment_status'='unpaid' then decision:='wait';
 else return jsonb_build_object('id',p_id,'decision','manual_review');end if;
 select * into o from pothead_private.menu_v2_payment_outcomes where reservation_id=p_id;
 if found then
  if o.session_id=sid and o.outcome=decision and o.payment_intent is not distinct from intent then return jsonb_build_object('id',p_id,'decision',case when decision='paid' then 'already_confirmed' else 'already_released' end);end if;
  return jsonb_build_object('id',p_id,'decision','manual_review');
 end if;
 if h.state<>'held' then return jsonb_build_object('id',p_id,'decision','manual_review');end if;
 if exists(select 1 from pothead_private.menu_v2_payment_quotes where session_id=sid and reservation_id<>p_id) or (intent is not null and exists(select 1 from pothead_private.menu_v2_payment_outcomes where payment_intent=intent and reservation_id<>p_id)) then return jsonb_build_object('id',p_id,'decision','manual_review');end if;
 -- Attach even if the original create response was lost, but only after trusted evidence.
 if p.phase='creating' then perform pothead_private.menu_v2_attach_payment(p_id,p_drop,sid);end if;
 if decision='wait' then return jsonb_build_object('id',p_id,'decision','wait');end if;
 insert into pothead_private.menu_v2_payment_outcomes(reservation_id,session_id,outcome,payment_intent) values(p_id,sid,decision,case when decision='paid' then intent else null end);
 if decision='paid' then
  insert into pothead_private.menu_v2_paid_rehearsals(reservation_id,drop_id,revision,slot_id,amounts,kitchen) values(p_id,p_drop,r.revision,r.slot_id,p.amounts,r.kitchen);
  return jsonb_build_object('id',p_id,'decision','confirm_once');
 end if;
 perform pothead_private.menu_v2_release_stock(p_id,p_drop);
 return jsonb_build_object('id',p_id,'decision','release_once');
end $$;
revoke all on function pothead_private.menu_v2_reconcile_payment(uuid,uuid,jsonb),pothead_private.menu_v2_payment_release_fence() from public,anon,authenticated,service_role;
commit;
