-- PH-050E3: scoped account-free recovery foundation, no email delivery or public issuance.
begin;
alter table pothead_private.commerce_control add column receipt_recovery_rehearsal_enabled boolean not null default false;
alter table pothead_private.commerce_control add column receipt_recovery_send_enabled boolean not null default false check(not receipt_recovery_send_enabled);
create table pothead_private.receipt_recovery_challenges(
 digest text primary key check(digest ~ '^[a-f0-9]{64}$'),
 hold_id uuid not null references pothead_private.checkout_contacts(hold_id) on delete restrict,
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 redeemed_at timestamptz,
 check(expires_at>created_at and expires_at<=created_at+interval '15 minutes')
);
create index receipt_recovery_hold_created on pothead_private.receipt_recovery_challenges(hold_id,created_at desc);
create table pothead_private.recovered_receipt_sessions(
 digest text primary key check(digest ~ '^[a-f0-9]{64}$'),
 challenge_digest text not null unique references pothead_private.receipt_recovery_challenges(digest) on delete restrict,
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 check(expires_at>created_at and expires_at<=created_at+interval '7 days')
);
alter table pothead_private.receipt_recovery_challenges enable row level security;
alter table pothead_private.recovered_receipt_sessions enable row level security;
revoke all on pothead_private.receipt_recovery_challenges,pothead_private.recovered_receipt_sessions from public,anon,authenticated,service_role;
-- Rehearsal explicitly restricted to fictional contact addresses. No raw token stored.
create function pothead_private.prepare_receipt_recovery(p_order uuid,p_email text,p_digest text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare h uuid; now_at timestamptz;
begin
 if current_setting('transaction_isolation')<>'read committed' or not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and receipt_recovery_rehearsal_enabled and not receipt_recovery_send_enabled) then raise exception 'PH_RECOVERY_DISABLED';end if;
 if p_order is null or p_email is null or length(p_email)>254 or p_email !~ '^[A-Za-z0-9._+-]+@example\.invalid$' or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' then return false;end if;
 perform pg_advisory_xact_lock(hashtextextended('pothead-receipt-recovery',0));
 now_at:=clock_timestamp();
 select ph.id into h from pothead_private.payment_holds ph join pothead_private.orders o on o.id=ph.converted_order_id join pothead_private.checkout_contacts c on c.hold_id=ph.id
 where ph.state='converted' and o.mode='stripe_test' and o.id=p_order and c.email=p_email and o.created_at>=now_at-interval '30 days';
 if h is null then return false;end if;
 if exists(select 1 from pothead_private.receipt_recovery_challenges where hold_id=h and created_at>now_at-interval '2 minutes') or (select count(*) from pothead_private.receipt_recovery_challenges where hold_id=h and created_at>now_at-interval '24 hours')>=3 or (select count(*) from pothead_private.receipt_recovery_challenges where created_at>now_at-interval '24 hours')>=10 then return false;end if;
 insert into pothead_private.receipt_recovery_challenges(digest,hold_id,created_at,expires_at) values(p_digest,h,now_at,now_at+interval '15 minutes') on conflict do nothing;
 return found;
end $$;
-- Atomic single-use exchange into a separate receipt-only capability. No checkout/pass rotation.
create function pothead_private.redeem_receipt_recovery(p_digest text,p_session_digest text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare ch pothead_private.receipt_recovery_challenges%rowtype;now_at timestamptz;
begin
 if current_setting('transaction_isolation')<>'read committed' or not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and receipt_recovery_rehearsal_enabled and not receipt_recovery_send_enabled) then raise exception 'PH_RECOVERY_DISABLED';end if;
 if p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or p_session_digest is null or p_session_digest !~ '^[a-f0-9]{64}$' or p_digest=p_session_digest then return false;end if;
 select * into ch from pothead_private.receipt_recovery_challenges where digest=p_digest for update;
 now_at:=clock_timestamp();
 if not found or ch.redeemed_at is not null or ch.expires_at<=now_at then return false;end if;
 insert into pothead_private.recovered_receipt_sessions(digest,challenge_digest,created_at,expires_at) values(p_session_digest,ch.digest,now_at,now_at+interval '7 days') on conflict do nothing;
 if not found then return false;end if;
 update pothead_private.receipt_recovery_challenges set redeemed_at=now_at where digest=ch.digest;
 return true;
end $$;
create function pothead_private.read_recovered_receipt(p_session_digest text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and receipt_recovery_rehearsal_enabled and not receipt_recovery_send_enabled) then raise exception 'PH_RECOVERY_DISABLED';end if;
 if p_session_digest is null or p_session_digest !~ '^[a-f0-9]{64}$' then raise exception 'PH_RECOVERY_UNAVAILABLE';end if;
 select pothead_private.checkout_receipt(h.id)->'receipt' into result
 from pothead_private.recovered_receipt_sessions s join pothead_private.receipt_recovery_challenges c on c.digest=s.challenge_digest
 join pothead_private.payment_holds h on h.id=c.hold_id and h.state='converted' join pothead_private.orders o on o.id=h.converted_order_id and o.mode='stripe_test'
 where s.digest=p_session_digest and s.expires_at>statement_timestamp() and c.redeemed_at is not null;
 if result is null or result='null'::jsonb then raise exception 'PH_RECOVERY_UNAVAILABLE';end if;
 return result;
end $$;
create function public.pothead_prepare_receipt_recovery(p_order uuid,p_email text,p_digest text) returns boolean language sql volatile security invoker set search_path='' as $$ select pothead_private.prepare_receipt_recovery(p_order,p_email,p_digest); $$;
create function public.pothead_redeem_receipt_recovery(p_digest text,p_session_digest text) returns boolean language sql volatile security invoker set search_path='' as $$ select pothead_private.redeem_receipt_recovery(p_digest,p_session_digest); $$;
create function public.pothead_read_recovered_receipt(p_session_digest text) returns jsonb language sql stable security invoker set search_path='' as $$ select pothead_private.read_recovered_receipt(p_session_digest); $$;
revoke all on function pothead_private.prepare_receipt_recovery(uuid,text,text),pothead_private.redeem_receipt_recovery(text,text),pothead_private.read_recovered_receipt(text),public.pothead_prepare_receipt_recovery(uuid,text,text),public.pothead_redeem_receipt_recovery(text,text),public.pothead_read_recovered_receipt(text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.prepare_receipt_recovery(uuid,text,text),pothead_private.redeem_receipt_recovery(text,text),pothead_private.read_recovered_receipt(text),public.pothead_prepare_receipt_recovery(uuid,text,text),public.pothead_redeem_receipt_recovery(text,text),public.pothead_read_recovered_receipt(text) to service_role;
commit;
