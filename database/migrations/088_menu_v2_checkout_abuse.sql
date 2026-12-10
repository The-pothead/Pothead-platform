-- PH-053H: bounded, independent rate budget for new checkout work. No payment/stock gate changes.
begin;
create table pothead_private.menu_v2_checkout_rate_budget(
 window_id bigint not null check(window_id>=0),
 network_digest text not null check(network_digest ~ '^[0-9a-f]{64}$'),
 action text not null check(action in ('issue','reserve')),
 used integer not null check(used between 1 and 24),
 primary key(window_id,network_digest,action)
);
alter table pothead_private.menu_v2_checkout_rate_budget enable row level security;
revoke all on table pothead_private.menu_v2_checkout_rate_budget from public,anon,authenticated,service_role;
create function pothead_private.menu_v2_checkout_rate_take(p_digest text,p_action text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare w bigint; cap integer; n integer;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 if p_digest is null or octet_length(p_digest)<>64 or p_digest !~ '^[0-9a-f]{64}$' or p_action is null or p_action not in ('issue','reserve') then raise exception 'PH_INVALID_CHECKOUT_COMMAND';end if;
 cap:=case p_action when 'issue' then 12 else 24 end;
 -- Serialize cap, cleanup and new key admission. Keep the transaction small and bounded.
 perform pg_advisory_xact_lock(hashtextextended('pothead-v2-checkout-rate-budget',0));
 w:=floor(extract(epoch from clock_timestamp())/600)::bigint;
 delete from pothead_private.menu_v2_checkout_rate_budget where window_id<w;
 select used into n from pothead_private.menu_v2_checkout_rate_budget where window_id=w and network_digest=p_digest and action=p_action;
 if found then
  if n>=cap then return false;end if;
  update pothead_private.menu_v2_checkout_rate_budget set used=used+1 where window_id=w and network_digest=p_digest and action=p_action;
  return true;
 end if;
 if (select count(*) from pothead_private.menu_v2_checkout_rate_budget)>=4096 then return false;end if;
 insert into pothead_private.menu_v2_checkout_rate_budget(window_id,network_digest,action,used) values(w,p_digest,p_action,1);
 return true;
end $$;
create function public.pothead_preview_menu_v2_checkout_rate_take(p_digest text,p_action text) returns boolean
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_checkout_rate_take(p_digest,p_action);$$;
revoke all on function pothead_private.menu_v2_checkout_rate_take(text,text),public.pothead_preview_menu_v2_checkout_rate_take(text,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_checkout_rate_take(text,text),public.pothead_preview_menu_v2_checkout_rate_take(text,text) to service_role;
commit;
