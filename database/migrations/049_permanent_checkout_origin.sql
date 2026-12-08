-- PH-050: owner-supervised permanent-domain sandbox. Default disabled.
-- Existing guest capabilities and Stripe retry payloads retain their preview origin.
begin;
alter table pothead_private.guest_passes add column permanent_origin boolean not null default false;
alter table pothead_private.commerce_control add column permanent_checkout_enabled boolean not null default false;
create function pothead_private.is_permanent_guest(p_code text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(p_code ~ '^[a-f0-9]{64}$',false) and exists(
  select 1 from pothead_private.guest_passes g where g.digest=encode(sha256(convert_to(p_code,'UTF8')),'hex') and g.browser_issued and g.permanent_origin);
$$;
create function pothead_private.permanent_guest_allowed(p_code text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from pothead_private.preview_gate where enabled)
 and exists(select 1 from pothead_private.commerce_control where singleton and permanent_checkout_enabled)
 and pothead_private.is_permanent_guest(p_code);
$$;
create function pothead_private.issue_permanent_checkout(p_code text,p_prior text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
begin
 if not exists(select 1 from pothead_private.commerce_control where singleton and permanent_checkout_enabled) then raise exception 'PH_CHECKOUT_DISABLED';end if;
 if p_prior is not null and not pothead_private.is_permanent_guest(p_prior) then raise exception 'PH_INVALID_PASS';end if;
 if not pothead_private.issue_browser_checkout(p_code,p_prior) then raise exception 'PH_INVALID_PASS';end if;
 update pothead_private.guest_passes set permanent_origin=true where digest=encode(sha256(convert_to(p_code,'UTF8')),'hex') and browser_issued;
 if not found then raise exception 'PH_INVALID_PASS';end if;
 return true;
end $$;
-- Keep legacy preview begin/attach unable to create a session with a different return URL.
create function pothead_private.checkout_worker_for_origin(p_action text,p_hold uuid,p_session text,p_permanent boolean) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 if not exists(select 1 from pothead_private.commerce_control where singleton and checkout_enabled and worker_enabled and (not p_permanent or permanent_checkout_enabled)) or not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_CHECKOUT_DISABLED';end if;
 if p_hold is null or p_permanent is null then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 if p_permanent is distinct from exists(select 1 from pothead_private.guest_passes where order_key=p_hold and browser_issued and permanent_origin) then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 if p_action='begin' and p_session is null then return pothead_private.payment_begin_create(p_hold);
 elsif p_action='attach' and p_session is not null and length(p_session)<=200 then return pothead_private.payment_attach_session(p_hold,p_session);
 else raise exception 'PH_INVALID_WORKER_REQUEST';end if;
end $$;
create or replace function pothead_private.checkout_worker(p_action text,p_hold uuid,p_session text) returns jsonb
language sql volatile security definer set search_path='' as $$ select pothead_private.checkout_worker_for_origin(p_action,p_hold,p_session,false); $$;
create function public.pothead_permanent_checkout_worker(p_action text,p_hold uuid,p_session text) returns jsonb
language sql volatile security invoker set search_path='' as $$ select pothead_private.checkout_worker_for_origin(p_action,p_hold,p_session,true); $$;
create function public.pothead_issue_permanent_checkout(p_code text,p_prior text) returns boolean
language sql volatile security invoker set search_path='' as $$ select pothead_private.issue_permanent_checkout(p_code,p_prior); $$;
create function public.pothead_permanent_guest_allowed(p_code text) returns boolean
language sql stable security invoker set search_path='' as $$ select pothead_private.permanent_guest_allowed(p_code); $$;
create or replace function public.pothead_issue_browser_checkout(p_code text,p_prior text) returns boolean
language plpgsql volatile security invoker set search_path='' as $$
begin
 if p_prior is not null and pothead_private.is_permanent_guest(p_prior) then raise exception 'PH_INVALID_PASS';end if;
 return pothead_private.issue_browser_checkout(p_code,p_prior);
end $$;
revoke all on function pothead_private.is_permanent_guest(text),pothead_private.permanent_guest_allowed(text),pothead_private.issue_permanent_checkout(text,text),pothead_private.checkout_worker_for_origin(text,uuid,text,boolean),public.pothead_permanent_checkout_worker(text,uuid,text),public.pothead_issue_permanent_checkout(text,text),public.pothead_permanent_guest_allowed(text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.is_permanent_guest(text),pothead_private.permanent_guest_allowed(text),pothead_private.issue_permanent_checkout(text,text),pothead_private.checkout_worker_for_origin(text,uuid,text,boolean),public.pothead_permanent_checkout_worker(text,uuid,text),public.pothead_issue_permanent_checkout(text,text),public.pothead_permanent_guest_allowed(text) to service_role;
commit;
