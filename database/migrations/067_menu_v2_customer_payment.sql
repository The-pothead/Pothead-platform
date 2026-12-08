-- PH-051D: private test-only customer payment quote and verified outcome ledger.
-- Separate provider identity from the owner rehearsal. No public RPC or provider calls.
begin;
alter table pothead_private.menu_v2_customer_control add column payment_enabled boolean not null default false;
create table pothead_private.menu_v2_customer_payment_quotes(
 reservation_id uuid primary key references pothead_private.menu_v2_customer_reservations(id),
 amounts jsonb not null check(jsonb_typeof(amounts)='object'),
 created_epoch bigint not null,
 expires_epoch bigint not null check(expires_epoch=created_epoch+2100),
 return_origin text not null check(return_origin ~ '^https://[a-z0-9-]+[.]vercel[.]app$' and return_origin<>'https://the-pothead.vercel.app'),
 phase text not null default 'unstarted' check(phase in ('unstarted','creating','attached')),
 session_id text unique check(session_id ~ '^cs_test_[A-Za-z0-9]+$' and length(session_id)<=200),
 check((phase='attached')=(session_id is not null))
);
create table pothead_private.menu_v2_customer_payment_outcomes(
 reservation_id uuid primary key references pothead_private.menu_v2_customer_payment_quotes(reservation_id),
 session_id text not null unique check(session_id ~ '^cs_test_[A-Za-z0-9]+$' and length(session_id)<=200),
 outcome text not null check(outcome in ('paid','expired_unpaid')),
 payment_intent text unique check(payment_intent ~ '^pi_[A-Za-z0-9]+$' and length(payment_intent)<=200),
 observed_at timestamptz not null default clock_timestamp(),
 check((outcome='paid')=(payment_intent is not null))
);
-- This is a test confirmation, NOT a production sale or actual fulfillment ticket.
create table pothead_private.menu_v2_customer_test_paid(
 reservation_id uuid primary key references pothead_private.menu_v2_customer_payment_outcomes(reservation_id),
 amounts jsonb not null,kitchen jsonb not null,
 confirmed_at timestamptz not null default clock_timestamp()
);
alter table pothead_private.menu_v2_customer_payment_quotes enable row level security;
alter table pothead_private.menu_v2_customer_payment_outcomes enable row level security;
alter table pothead_private.menu_v2_customer_test_paid enable row level security;
revoke all on pothead_private.menu_v2_customer_payment_quotes,pothead_private.menu_v2_customer_payment_outcomes,pothead_private.menu_v2_customer_test_paid from public,anon,authenticated,service_role;

-- Same lock order as reservation creation. Provider reconciliation has no browser proof
-- requirement, because it must settle existing attempts even after session expiry.
create function pothead_private.menu_v2_customer_payment_lock(p_id uuid) returns pothead_private.menu_v2_customer_allocations
language plpgsql volatile set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;
begin
 if p_id is null then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,506066));
 select * into a from pothead_private.menu_v2_customer_allocations where id=p_id;
 if not found then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 perform 1 from pothead_private.drops where id=a.drop_id for update;
 select * into strict a from pothead_private.menu_v2_customer_allocations where id=p_id;
 return a;
end $$;
create function pothead_private.menu_v2_customer_payment_owner(p_session uuid,p_digest text,p_id uuid) returns pothead_private.menu_v2_customer_allocations
language plpgsql volatile set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;n bigint;
begin
 if p_session is null or p_digest is null then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-v2-checkout:'||p_session::text,0));
 begin a:=pothead_private.menu_v2_customer_payment_lock(p_id);
 exception when raise_exception then if sqlerrm='PH_INVALID_CUSTOMER_PAYMENT' then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';else raise;end if;end;
 n:=floor(extract(epoch from clock_timestamp()));
 if a.session_id<>p_session or not exists(select 1 from pothead_private.menu_v2_customer_sessions where id=p_session and digest=p_digest and revoked_at is null and issued_epoch<=n and expires_epoch>n) then raise exception 'PH_CHECKOUT_SESSION_REQUIRED';end if;
 return a;
end $$;

create function pothead_private.menu_v2_customer_payment_window(p_drop uuid,p_slot uuid,p_session uuid,p_expiry bigint) returns boolean
language sql volatile set search_path='' as $$
 select exists(
  select 1 from pothead_private.drops d
  join pothead_private.menu_v2_customer_publications p on p.drop_id=d.id
  join pothead_private.pickup_slots s on s.id=p_slot and s.drop_id=d.id
  join pothead_private.locations l on l.id=d.location_id
  join pothead_private.menu_v2_customer_sessions cs on cs.id=p_session
  where d.id=p_drop and d.status='draft' and p.closed_at is null and l.active
   and d.sales_open_at<=clock_timestamp()
   and extract(epoch from d.sales_close_at)>=p_expiry
   and extract(epoch from s.starts_at)>=p_expiry
   and cs.revoked_at is null and cs.expires_epoch>=p_expiry
 );
$$;

-- Only an explicitly fictional zero-tax snapshot may reach this test ledger.
create function pothead_private.menu_v2_customer_stage_payment(p_session uuid,p_digest text,p_id uuid,p_amounts jsonb,p_origin text) returns jsonb
language plpgsql volatile set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;r pothead_private.menu_v2_customer_reservations%rowtype;p pothead_private.menu_v2_customer_payment_quotes%rowtype;p_drop uuid;
 n bigint;line jsonb;total bigint:=0;taxable bigint:=0;ids text[]:='{}';positive integer:=0;
begin
 a:=pothead_private.menu_v2_customer_payment_owner(p_session,p_digest,p_id);
 p_drop:=a.drop_id;
 select * into strict r from pothead_private.menu_v2_customer_reservations where id=p_id;
 select * into p from pothead_private.menu_v2_customer_payment_quotes where reservation_id=p_id;
 if found then
  if p.amounts is distinct from p_amounts or p.return_origin is distinct from p_origin then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return to_jsonb(p);
 end if;
 if a.state<>'held' then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_control where enabled and payment_enabled) then raise exception 'PH_V2_CUSTOMER_PAYMENT_DISABLED';end if;
 if p_origin is null or p_origin !~ '^https://[a-z0-9-]+\.vercel\.app$' or p_origin='https://the-pothead.vercel.app' or
 jsonb_typeof(p_amounts) is distinct from 'object' or octet_length(p_amounts::text)>131072 or
 p_amounts->>'currency' is distinct from 'usd' or p_amounts->>'version' is distinct from p_drop::text||':'||a.revision::text or
 p_amounts->'policy'->>'mode' is distinct from 'fictional_no_tax' or p_amounts->'policy'->'rateBasisPoints' is distinct from '0'::jsonb or
 p_amounts->'taxCents' is distinct from '0'::jsonb or p_amounts->'subtotalCents' is distinct from to_jsonb(r.subtotal_cents) or
 p_amounts->'totalCents' is distinct from to_jsonb(r.subtotal_cents) or r.subtotal_cents not between 50 and 99999999 or
 jsonb_typeof(p_amounts->'lines') is distinct from 'array' then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 if jsonb_array_length(p_amounts->'lines') not between 1 and 200 then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 for line in select value from jsonb_array_elements(p_amounts->'lines') loop
  if not pothead_private.menu_v2_text(line->'id',1,160) or not pothead_private.menu_v2_text(line->'label',1,240) or
   not pothead_private.menu_v2_int(line->'cents',0,99999999) or jsonb_typeof(line->'taxable') is distinct from 'boolean' or line->>'id'=any(ids) then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
  ids:=array_append(ids,line->>'id');total:=total+(line->>'cents')::bigint;
  if line->'taxable'='true'::jsonb then taxable:=taxable+(line->>'cents')::bigint;end if;
 end loop;
 if total<>r.subtotal_cents or taxable<>0 or p_amounts->'taxableCents' is distinct from to_jsonb(taxable) then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;

 select count(*) into positive from jsonb_array_elements(p_amounts->'lines') where (value->>'cents')::bigint>0;
 if positive not between 1 and 100 then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 n:=floor(extract(epoch from clock_timestamp()));
 if not pothead_private.menu_v2_customer_payment_window(a.drop_id,a.slot_id,p_session,n+2100) then raise exception 'PH_RESERVATION_WINDOW';end if;
 insert into pothead_private.menu_v2_customer_payment_quotes(reservation_id,amounts,created_epoch,expires_epoch,return_origin) values(p_id,p_amounts,n,n+2100,p_origin) returning * into p;
 return to_jsonb(p);
end $$;

-- Durable fence MUST be committed before a provider create request is sent.
create function pothead_private.menu_v2_customer_begin_payment(p_session uuid,p_digest text,p_id uuid) returns jsonb
language plpgsql volatile set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;p pothead_private.menu_v2_customer_payment_quotes%rowtype;n bigint;
begin
 a:=pothead_private.menu_v2_customer_payment_owner(p_session,p_digest,p_id);
 select * into p from pothead_private.menu_v2_customer_payment_quotes where reservation_id=p_id;
 if not found or a.state<>'held' then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 if not exists(select 1 from pothead_private.menu_v2_customer_control where enabled and payment_enabled) then raise exception 'PH_V2_CUSTOMER_PAYMENT_DISABLED';end if;
 n:=floor(extract(epoch from clock_timestamp()));
 if p.phase<>'attached' and (p.expires_epoch-n<1800 or not pothead_private.menu_v2_customer_payment_window(a.drop_id,a.slot_id,p_session,p.expires_epoch)) then raise exception 'PH_STRIPE_RECONCILIATION_REQUIRED';end if;
 if p.phase='unstarted' then update pothead_private.menu_v2_customer_payment_quotes set phase='creating' where reservation_id=p_id returning * into p;end if;
 return to_jsonb(p);
end $$;

-- Trusted adapter only, after verified provider response. Recovery is allowed while disabled.
create function pothead_private.menu_v2_customer_attach_payment(p_id uuid,p_session text) returns jsonb
language plpgsql volatile set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;p pothead_private.menu_v2_customer_payment_quotes%rowtype;
begin
 a:=pothead_private.menu_v2_customer_payment_lock(p_id);
 select * into p from pothead_private.menu_v2_customer_payment_quotes where reservation_id=p_id;
 if not found or p.phase='unstarted' or p_session is null or p_session !~ '^cs_test_[A-Za-z0-9]+$' or length(p_session)>200 then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 if p.phase='attached' then
  if p.session_id is distinct from p_session then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return to_jsonb(p);
 end if;
 if a.state<>'held' or exists(select 1 from pothead_private.menu_v2_payment_quotes where session_id=p_session) then raise exception 'PH_PAYMENT_REVIEW';end if;
 update pothead_private.menu_v2_customer_payment_quotes set phase='attached',session_id=p_session where reservation_id=p_id returning * into p;
 return to_jsonb(p);
end $$;

-- Monotonic allocation states. Provider attempts can only be settled by matching evidence.
create function pothead_private.menu_v2_customer_payment_fence() returns trigger language plpgsql set search_path='' as $$
begin
 if old.state=new.state then return new;end if;
 if old.state<>'held' then raise exception 'PH_PAYMENT_REVIEW';end if;
 if new.state='consumed' and not exists(select 1 from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=old.id and outcome='paid') then raise exception 'PH_PAYMENT_REVIEW';end if;
 if new.state='released' and exists(select 1 from pothead_private.menu_v2_customer_payment_quotes where reservation_id=old.id and phase in ('creating','attached')) and not exists(select 1 from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=old.id and outcome='expired_unpaid') then raise exception 'PH_PAYMENT_REVIEW';end if;
 return new;
end $$;
create trigger menu_v2_customer_payment_fence before update of state on pothead_private.menu_v2_customer_allocations for each row execute function pothead_private.menu_v2_customer_payment_fence();

-- Cancellation before provider creation is safe. Never use session expiry as provider evidence.
create function pothead_private.menu_v2_customer_cancel_unsent(p_session uuid,p_digest text,p_id uuid) returns jsonb
language plpgsql volatile set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;
begin
 a:=pothead_private.menu_v2_customer_payment_owner(p_session,p_digest,p_id);
 if a.state='consumed' then raise exception 'PH_PAYMENT_REVIEW';end if;
 if a.state='held' then update pothead_private.menu_v2_customer_allocations set state='released' where id=p_id returning * into a;end if;
 return jsonb_build_object('id',p_id,'state',a.state);
end $$;

-- Evidence MUST be retrieved from Stripe by a trusted test worker, not taken from browser or webhook bodies.
create function pothead_private.menu_v2_customer_reconcile_payment(p_id uuid,p_facts jsonb) returns jsonb
language plpgsql volatile set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;r pothead_private.menu_v2_customer_reservations%rowtype;p pothead_private.menu_v2_customer_payment_quotes%rowtype;o pothead_private.menu_v2_customer_payment_outcomes%rowtype;sid text;intent text;decision text;
begin
 if jsonb_typeof(p_facts) is distinct from 'object' or octet_length(p_facts::text)>8192 then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 a:=pothead_private.menu_v2_customer_payment_lock(p_id);
 select * into strict r from pothead_private.menu_v2_customer_reservations where id=p_id;
 select * into p from pothead_private.menu_v2_customer_payment_quotes where reservation_id=p_id;
 if not found or p.phase='unstarted' then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 sid:=p_facts->>'id';intent:=p_facts->>'payment_intent';
 if sid is null or sid !~ '^cs_test_[A-Za-z0-9]+$' or length(sid)>200 or (p.phase='attached' and p.session_id is distinct from sid) or
 p_facts->'livemode' is distinct from 'false'::jsonb or p_facts->>'mode' is distinct from 'payment' or
 p_facts->>'currency' is distinct from 'usd' or p_facts->>'client_reference_id' is distinct from p_id::text or
 p_facts->'metadata'->>'reservation_id' is distinct from p_id::text or p_facts->'metadata'->>'environment' is distinct from 'pothead-v2-customer-test' or
 p_facts->'amount_subtotal' is distinct from p.amounts->'subtotalCents' or p_facts->'amount_total' is distinct from p.amounts->'totalCents' or
 p_facts->'expires_at' is distinct from to_jsonb(p.expires_epoch) or p_facts->'total_details'->'amount_tax' is distinct from p.amounts->'taxCents' or
 p_facts->'total_details'->'amount_discount' is distinct from '0'::jsonb or p_facts->'total_details'->'amount_shipping' is distinct from '0'::jsonb then
  return jsonb_build_object('id',p_id,'decision','manual_review');
 end if;
 if p_facts->>'status'='complete' and p_facts->>'payment_status'='paid' and intent ~ '^pi_[A-Za-z0-9]+$' and length(intent)<=200 then decision:='paid';
 elsif p_facts->>'status'='expired' and p_facts->>'payment_status'='unpaid' and p_facts->'payment_intent'='null'::jsonb then decision:='expired_unpaid';
 elsif p_facts->>'status' in ('open','complete') and p_facts->>'payment_status'='unpaid' then decision:='wait';
 else return jsonb_build_object('id',p_id,'decision','manual_review');end if;
 select * into o from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=p_id;
 if found then
  if o.session_id=sid and o.outcome=decision and o.payment_intent is not distinct from intent then return jsonb_build_object('id',p_id,'decision',case when decision='paid' then 'already_confirmed' else 'already_released' end);end if;
  return jsonb_build_object('id',p_id,'decision','manual_review');
 end if;
 if a.state<>'held' then return jsonb_build_object('id',p_id,'decision','manual_review');end if;
 if exists(select 1 from pothead_private.menu_v2_customer_payment_quotes where session_id=sid and reservation_id<>p_id) or exists(select 1 from pothead_private.menu_v2_payment_quotes where session_id=sid) or
 (intent is not null and (exists(select 1 from pothead_private.menu_v2_customer_payment_outcomes where payment_intent=intent and reservation_id<>p_id) or exists(select 1 from pothead_private.menu_v2_payment_outcomes where payment_intent=intent))) then return jsonb_build_object('id',p_id,'decision','manual_review');end if;
 if p.phase='creating' then perform pothead_private.menu_v2_customer_attach_payment(p_id,sid);end if;
 if decision='wait' then return jsonb_build_object('id',p_id,'decision','wait');end if;
 insert into pothead_private.menu_v2_customer_payment_outcomes(reservation_id,session_id,outcome,payment_intent) values(p_id,sid,decision,case when decision='paid' then intent else null end);
 if decision='paid' then
  insert into pothead_private.menu_v2_customer_test_paid(reservation_id,amounts,kitchen) values(p_id,p.amounts,r.kitchen);
  update pothead_private.menu_v2_customer_allocations set state='consumed' where id=p_id;
  return jsonb_build_object('id',p_id,'decision','confirm_once');
 end if;
 update pothead_private.menu_v2_customer_allocations set state='released' where id=p_id;
 return jsonb_build_object('id',p_id,'decision','release_once');
end $$;
revoke all on function pothead_private.menu_v2_customer_payment_lock(uuid),pothead_private.menu_v2_customer_payment_owner(uuid,text,uuid),pothead_private.menu_v2_customer_payment_window(uuid,uuid,uuid,bigint),pothead_private.menu_v2_customer_stage_payment(uuid,text,uuid,jsonb,text),pothead_private.menu_v2_customer_begin_payment(uuid,text,uuid),pothead_private.menu_v2_customer_attach_payment(uuid,text),pothead_private.menu_v2_customer_payment_fence(),pothead_private.menu_v2_customer_cancel_unsent(uuid,text,uuid),pothead_private.menu_v2_customer_reconcile_payment(uuid,jsonb) from public,anon,authenticated,service_role;
commit;
