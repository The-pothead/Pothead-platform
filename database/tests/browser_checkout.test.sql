\set ON_ERROR_STOP on
begin;
update pothead_private.commerce_control set browser_checkout_enabled=true,checkout_enabled=true,worker_enabled=true where singleton;
do $$ declare c text:=repeat('a',64);n text:=repeat('b',64);g uuid;begin
 if has_function_privilege('anon','public.pothead_issue_browser_checkout(text,text)','EXECUTE') or has_function_privilege('authenticated','public.pothead_issue_browser_checkout(text,text)','EXECUTE') then raise exception 'issuance grant leak';end if;
 if not public.pothead_issue_browser_checkout(c,null) then raise exception 'issue failed';end if;
 select order_key into g from pothead_private.guest_passes where digest=encode(sha256(convert_to(c,'UTF8')),'hex') and browser_issued;
 if g is null or exists(select 1 from pothead_private.payment_holds where id=g) then raise exception 'session unexpectedly reserved';end if;
 if public.pothead_paid_guest_worker(c,'catalog',null,null,null)->>'reservationId' is not null then raise exception 'new session not empty';end if;
 begin perform pothead_private.require_guest_pass(c);raise exception 'legacy demo bypass';exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise;end if;end;
 begin perform public.pothead_issue_browser_checkout(n,c);raise exception 'active session rotation';exception when raise_exception then if sqlerrm<>'PH_EXISTING_SESSION' then raise;end if;end;
 update pothead_private.guest_passes set expires_at=now()-interval '1 minute' where order_key=g;
 if not public.pothead_issue_browser_checkout(n,c) then raise exception 'expired empty session rotation failed';end if;
 update pothead_private.commerce_control set browser_checkout_enabled=false where singleton;
 begin perform public.pothead_issue_browser_checkout(repeat('c',64),null);raise exception 'disabled gate bypass';exception when raise_exception then if sqlerrm<>'PH_CHECKOUT_DISABLED' then raise;end if;end;
end $$;
rollback;
