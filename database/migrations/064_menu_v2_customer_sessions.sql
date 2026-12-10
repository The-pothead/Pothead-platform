-- PH-051: durable private customer checkout capability records.
-- No public RPC, no service grants, no reservations or payment changes.
begin;
create table pothead_private.menu_v2_customer_sessions(
 id uuid primary key,
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 issued_epoch bigint not null check(issued_epoch between 1 and 253402293599),
 expires_epoch bigint not null check(expires_epoch=issued_epoch+7200),
 revoked_at timestamptz
);
alter table pothead_private.menu_v2_customer_sessions enable row level security;
revoke all on table pothead_private.menu_v2_customer_sessions from public,anon,authenticated,service_role;

-- Return only to a future trusted server adapter. Persist the digest, never the raw secret.
create function pothead_private.menu_v2_customer_session_read(p_id uuid,p_digest text) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',s.id,'digest',s.digest,'issuedAt',s.issued_epoch,'expiresAt',s.expires_epoch)
 from pothead_private.menu_v2_customer_sessions s
 where s.id=p_id and s.digest=p_digest and s.revoked_at is null
 and s.issued_epoch<=floor(extract(epoch from statement_timestamp()))
 and s.expires_epoch>floor(extract(epoch from statement_timestamp()));
$$;

create function pothead_private.menu_v2_customer_session_issue(p_id uuid,p_digest text,p_issued bigint) returns jsonb
language plpgsql volatile set search_path='' as $$
declare s pothead_private.menu_v2_customer_sessions%rowtype; n bigint; 
begin
 if p_id is null or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or p_issued is null or p_issued not between 1 and 253402293599 then raise exception 'PH_INVALID_CHECKOUT_SESSION';end if;
 n:=floor(extract(epoch from clock_timestamp()));
 perform pg_advisory_xact_lock(hashtextextended('pothead-v2-checkout:'||p_id::text,0));
 select * into s from pothead_private.menu_v2_customer_sessions where id=p_id;
 if found then
  if s.digest is distinct from p_digest or s.issued_epoch is distinct from p_issued then raise exception 'PH_IDEMPOTENCY_CONFLICT';end if;
  if s.revoked_at is not null or n<s.issued_epoch or n>=s.expires_epoch then raise exception 'PH_INVALID_CHECKOUT_SESSION';end if;
 else
  if p_issued>n or p_issued<n-60 then raise exception 'PH_INVALID_CHECKOUT_SESSION';end if;
  insert into pothead_private.menu_v2_customer_sessions(id,digest,issued_epoch,expires_epoch)
  values(p_id,p_digest,p_issued,p_issued+7200) returning * into s;
 end if;
 return jsonb_build_object('id',s.id,'digest',s.digest,'issuedAt',s.issued_epoch,'expiresAt',s.expires_epoch);
end $$;
create function pothead_private.menu_v2_customer_session_revoke(p_id uuid,p_digest text) returns boolean
language plpgsql volatile set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('pothead-v2-checkout:'||p_id::text,0));
 update pothead_private.menu_v2_customer_sessions set revoked_at=coalesce(revoked_at,clock_timestamp()) where id=p_id and digest=p_digest;
 return found;
end $$;
revoke all on function pothead_private.menu_v2_customer_session_read(uuid,text),pothead_private.menu_v2_customer_session_issue(uuid,text,bigint),pothead_private.menu_v2_customer_session_revoke(uuid,text) from public,anon,authenticated,service_role;
commit;
