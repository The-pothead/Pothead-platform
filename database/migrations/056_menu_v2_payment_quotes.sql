-- PH-050M3: private immutable sandbox payment quotes and session fences.
-- No public RPC, no actual Stripe call, no paid conversion in this migration.
begin;
create table pothead_private.menu_v2_payment_quotes(
 reservation_id uuid primary key references pothead_private.menu_v2_order_rehearsals(id),
 amounts jsonb not null check(jsonb_typeof(amounts)='object'),
 created_epoch bigint not null,
 expires_epoch bigint not null check(expires_epoch=created_epoch+2100),
 return_origin text not null check(return_origin ~ '^https://[a-z0-9-]+\.vercel\.app$' and return_origin<>'https://the-pothead.vercel.app'),
 phase text not null default 'unstarted' check(phase in ('unstarted','creating','attached')),
 session_id text unique check(session_id ~ '^cs_test_[A-Za-z0-9]+$'),
 check((phase='attached')=(session_id is not null))
);
alter table pothead_private.menu_v2_payment_quotes enable row level security;
revoke all on pothead_private.menu_v2_payment_quotes from public,anon,authenticated,service_role;

-- Only explicitly fictional zero-tax rehearsal is supported until provider tax parity is approved.
create function pothead_private.menu_v2_stage_payment(p_id uuid,p_drop uuid,p_amounts jsonb,p_origin text) returns jsonb
language plpgsql volatile set search_path='' as $$
declare r pothead_private.menu_v2_order_rehearsals%rowtype;h pothead_private.menu_v2_stock_holds%rowtype;p pothead_private.menu_v2_payment_quotes%rowtype;d pothead_private.drops%rowtype;
 n bigint;cutoff bigint;line jsonb;total bigint:=0;taxable bigint:=0;ids text[]:='{}';
begin
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,505055));
 select * into d from pothead_private.drops where id=p_drop for update;
 if not found then raise exception 'PH_INVALID_DROP';end if;
 select * into r from pothead_private.menu_v2_order_rehearsals where id=p_id and drop_id=p_drop;
 if not found then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 select * into p from pothead_private.menu_v2_payment_quotes where reservation_id=p_id;
 if found then
  if p.amounts is distinct from p_amounts or p.return_origin is distinct from p_origin then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return to_jsonb(p);
 end if;
 select * into strict h from pothead_private.menu_v2_stock_holds where id=p_id;
 if h.state<>'held' or d.status<>'draft' or r.revision is distinct from (select max(revision) from pothead_private.menu_v2_drop_snapshots where drop_id=p_drop) then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 if p_origin is null or p_origin !~ '^https://[a-z0-9-]+\.vercel\.app$' or p_origin='https://the-pothead.vercel.app' or
 jsonb_typeof(p_amounts) is distinct from 'object' or octet_length(p_amounts::text)>131072 or
 p_amounts->>'currency' is distinct from 'usd' or p_amounts->>'version' is distinct from p_drop::text||':'||r.revision::text or
 p_amounts->'policy'->>'mode' is distinct from 'fictional_no_tax' or p_amounts->'policy'->'rateBasisPoints' is distinct from '0'::jsonb or
 p_amounts->'taxCents' is distinct from '0'::jsonb or p_amounts->'subtotalCents' is distinct from to_jsonb(r.subtotal_cents) or
 p_amounts->'totalCents' is distinct from to_jsonb(r.subtotal_cents) or r.subtotal_cents not between 50 and 99999999 or
 jsonb_typeof(p_amounts->'lines') is distinct from 'array' then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 if jsonb_array_length(p_amounts->'lines') not between 1 and 200 then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 for line in select value from jsonb_array_elements(p_amounts->'lines') loop
  if not pothead_private.menu_v2_text(line->'id',1,160) or not pothead_private.menu_v2_text(line->'label',1,240) or
   not pothead_private.menu_v2_int(line->'cents',0,99999999) or jsonb_typeof(line->'taxable') is distinct from 'boolean' or line->>'id'=any(ids) then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
  ids:=array_append(ids,line->>'id');total:=total+(line->>'cents')::bigint;
  if line->'taxable'='true'::jsonb then taxable:=taxable+(line->>'cents')::bigint;end if;
 end loop;
 if total<>r.subtotal_cents or p_amounts->'taxableCents' is distinct from to_jsonb(taxable) then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 n:=floor(extract(epoch from clock_timestamp()));cutoff:=floor(extract(epoch from least(d.sales_close_at,(select starts_at from pothead_private.pickup_slots where id=r.slot_id))));
 if cutoff<n+2100 then raise exception 'PH_RESERVATION_WINDOW';end if;
 insert into pothead_private.menu_v2_payment_quotes(reservation_id,amounts,created_epoch,expires_epoch,return_origin) values(p_id,p_amounts,n,n+2100,p_origin) returning * into p;
 return to_jsonb(p);
end $$;

-- Begin before any external request. After beginning, generic rehearsal release is fenced.
create function pothead_private.menu_v2_begin_payment(p_id uuid,p_drop uuid) returns jsonb
language plpgsql volatile set search_path='' as $$
declare p pothead_private.menu_v2_payment_quotes%rowtype;h pothead_private.menu_v2_stock_holds%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,505055));
 perform 1 from pothead_private.drops where id=p_drop for update;
 select * into h from pothead_private.menu_v2_stock_holds where id=p_id and drop_id=p_drop;
 if not found or h.state<>'held' then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 select * into p from pothead_private.menu_v2_payment_quotes where reservation_id=p_id;
 if not found then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 if p.phase<>'attached' and p.expires_epoch-floor(extract(epoch from clock_timestamp()))<1800 then raise exception 'PH_STRIPE_RECONCILIATION_REQUIRED';end if;
 if p.phase='unstarted' then update pothead_private.menu_v2_payment_quotes set phase='creating' where reservation_id=p_id returning * into p;end if;
 return to_jsonb(p);
end $$;
create function pothead_private.menu_v2_attach_payment(p_id uuid,p_drop uuid,p_session text) returns jsonb
language plpgsql volatile set search_path='' as $$
declare p pothead_private.menu_v2_payment_quotes%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,505055));
 perform 1 from pothead_private.drops where id=p_drop for update;
 if p_session is null or p_session !~ '^cs_test_[A-Za-z0-9]+$' or length(p_session)>200 or not exists(select 1 from pothead_private.menu_v2_stock_holds where id=p_id and drop_id=p_drop and state='held') then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 select * into p from pothead_private.menu_v2_payment_quotes where reservation_id=p_id;
 if not found or p.phase='unstarted' then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 if p.phase='attached' then
  if p.session_id is distinct from p_session then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  return to_jsonb(p);
 end if;
 update pothead_private.menu_v2_payment_quotes set phase='attached',session_id=p_session where reservation_id=p_id returning * into p;
 return to_jsonb(p);
end $$;

create function pothead_private.menu_v2_payment_release_fence() returns trigger language plpgsql set search_path='' as $$
begin
 if old.state='held' and new.state='released' and exists(select 1 from pothead_private.menu_v2_payment_quotes where reservation_id=old.id and phase in ('creating','attached')) then raise exception 'PH_PAYMENT_REVIEW';end if;
 return new;
end $$;
create trigger menu_v2_payment_release_fence before update of state on pothead_private.menu_v2_stock_holds for each row execute function pothead_private.menu_v2_payment_release_fence();
revoke all on function pothead_private.menu_v2_stage_payment(uuid,uuid,jsonb,text),pothead_private.menu_v2_begin_payment(uuid,uuid),pothead_private.menu_v2_attach_payment(uuid,uuid,text),pothead_private.menu_v2_payment_release_fence() from public,anon,authenticated,service_role;
commit;
