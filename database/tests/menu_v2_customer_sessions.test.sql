\set ON_ERROR_STOP on
begin;
do $$
declare a uuid:='64000000-0000-4000-8000-000000000001'; b uuid:='64000000-0000-4000-8000-000000000002'; d text:=repeat('a',64); e text:=repeat('b',64); n bigint:=floor(extract(epoch from clock_timestamp())); issued jsonb; role_name text;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(role_name,'pothead_private.menu_v2_customer_sessions','SELECT,INSERT,UPDATE,DELETE') or
     has_function_privilege(role_name,'pothead_private.menu_v2_customer_session_read(uuid,text)','EXECUTE') or
     has_function_privilege(role_name,'pothead_private.menu_v2_customer_session_issue(uuid,text,bigint)','EXECUTE') or
     has_function_privilege(role_name,'pothead_private.menu_v2_customer_session_revoke(uuid,text)','EXECUTE') then raise exception 'customer session privilege leak: %',role_name;end if;
 end loop;
 if not (select relrowsecurity from pg_class where oid='pothead_private.menu_v2_customer_sessions'::regclass) then raise exception 'customer session RLS missing';end if;
 issued:=pothead_private.menu_v2_customer_session_issue(a,d,n);
 if issued->>'id'<>a::text or issued->>'digest'<>d or (issued->>'issuedAt')::bigint<>n or (issued->>'expiresAt')::bigint<>n+7200 then raise exception 'bad issued session';end if;
 if issued is distinct from pothead_private.menu_v2_customer_session_issue(a,d,n) or issued is distinct from pothead_private.menu_v2_customer_session_read(a,d) then raise exception 'exact replay/read mismatch';end if;
 if pothead_private.menu_v2_customer_session_read(a,e) is not null or pothead_private.menu_v2_customer_session_read(b,d) is not null then raise exception 'cross-session disclosure';end if;
 begin perform pothead_private.menu_v2_customer_session_issue(a,e,n);raise exception 'changed replay accepted';exception when raise_exception then if sqlerrm<>'PH_IDEMPOTENCY_CONFLICT' then raise;end if;end;
 begin perform pothead_private.menu_v2_customer_session_issue(b,e,n-61);raise exception 'stale issuance accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_CHECKOUT_SESSION' then raise;end if;end;
 begin perform pothead_private.menu_v2_customer_session_issue(b,e,n+120);raise exception 'future issuance accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_CHECKOUT_SESSION' then raise;end if;end;
 if pothead_private.menu_v2_customer_session_revoke(a,e) then raise exception 'wrong digest revoked session';end if;
 if not pothead_private.menu_v2_customer_session_revoke(a,d) or not pothead_private.menu_v2_customer_session_revoke(a,d) then raise exception 'revocation replay failed';end if;
 if pothead_private.menu_v2_customer_session_read(a,d) is not null then raise exception 'revoked session readable';end if;
 begin perform pothead_private.menu_v2_customer_session_issue(a,d,n);raise exception 'revoked session resurrected';exception when raise_exception then if sqlerrm<>'PH_INVALID_CHECKOUT_SESSION' then raise;end if;end;
 insert into pothead_private.menu_v2_customer_sessions(id,digest,issued_epoch,expires_epoch) values(b,e,n-7201,n-1);
 if pothead_private.menu_v2_customer_session_read(b,e) is not null then raise exception 'expired session readable';end if;
 begin perform pothead_private.menu_v2_customer_session_issue(b,e,n-7201);raise exception 'expired session resurrected';exception when raise_exception then if sqlerrm<>'PH_INVALID_CHECKOUT_SESSION' then raise;end if;end;
 if (select count(*) from pothead_private.menu_v2_customer_sessions)<>2 then raise exception 'unexpected duplicate session';end if;
end $$;
rollback;
