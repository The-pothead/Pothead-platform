\set ON_ERROR_STOP on
begin;
update pothead_private.commerce_control set browser_checkout_enabled=true,checkout_enabled=true,worker_enabled=true,permanent_checkout_enabled=false where singleton;
do $$ declare c text:=repeat('1',64); p text:=repeat('2',64); n text:=repeat('3',64); h uuid; l uuid;
begin
 if has_function_privilege('anon','public.pothead_issue_permanent_checkout(text,text)','EXECUTE') or has_function_privilege('authenticated','public.pothead_permanent_checkout_worker(text,uuid,text)','EXECUTE') or has_function_privilege('anon','public.pothead_permanent_guest_allowed(text)','EXECUTE') then raise exception 'permanent grant leak';end if;
 begin perform public.pothead_issue_permanent_checkout(p,null);raise exception 'disabled gate accepted';exception when raise_exception then if sqlerrm<>'PH_CHECKOUT_DISABLED' then raise;end if;end;
 perform public.pothead_issue_browser_checkout(c,null);
 update pothead_private.commerce_control set permanent_checkout_enabled=true where singleton;
 -- Run issuance as a separate statement; STABLE predicates otherwise use the snapshot from before issuance.
 if not public.pothead_issue_permanent_checkout(p,null) then raise exception 'permanent issuance failed';end if;
 if not public.pothead_permanent_guest_allowed(p) or public.pothead_permanent_guest_allowed(c) then raise exception 'origin binding failed';end if;
 select order_key into h from pothead_private.guest_passes where digest=encode(sha256(convert_to(p,'UTF8')),'hex');
 select order_key into l from pothead_private.guest_passes where digest=encode(sha256(convert_to(c,'UTF8')),'hex');
 if h is null or l is null or exists(select 1 from pothead_private.payment_holds where id in(h,l)) then raise exception 'unexpected reservation';end if;
 begin perform public.pothead_checkout_worker('begin',h,null);raise exception 'preview worker accepted permanent hold';exception when raise_exception then if sqlerrm<>'PH_INVALID_WORKER_REQUEST' then raise;end if;end;
 begin perform public.pothead_permanent_checkout_worker('begin',l,null);raise exception 'permanent worker accepted preview hold';exception when raise_exception then if sqlerrm<>'PH_INVALID_WORKER_REQUEST' then raise;end if;end;
 begin perform public.pothead_issue_permanent_checkout(n,c);raise exception 'preview prior accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise;end if;end;
 begin perform public.pothead_issue_browser_checkout(n,p);raise exception 'permanent prior accepted';exception when raise_exception then if sqlerrm<>'PH_INVALID_PASS' then raise;end if;end;
 update pothead_private.commerce_control set permanent_checkout_enabled=false where singleton;
 if public.pothead_permanent_guest_allowed(p) then raise exception 'disabled gate leaked capability';end if;
end $$;
rollback;
