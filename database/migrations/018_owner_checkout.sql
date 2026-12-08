-- PH-033B owner-only checkout preparation. Disabled until sandbox acceptance.
begin;
alter table pothead_private.commerce_control add column checkout_enabled boolean not null default false;
create function pothead_private.preview_checkout_reserve(p_drop uuid,p_slot uuid,p_key uuid,p_lines jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 perform pothead_private.preview_require_owner();
 if not exists(select 1 from pothead_private.commerce_control where singleton and checkout_enabled and worker_enabled) then raise exception 'PH_CHECKOUT_DISABLED';end if;
 return pothead_private.reserve_test_payment(p_drop,p_slot,p_key,p_lines);
end $$;
create function public.pothead_preview_checkout_reserve(p_drop uuid,p_slot uuid,p_key uuid,p_lines jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_checkout_reserve(p_drop,p_slot,p_key,p_lines); $$;
create function pothead_private.checkout_worker(p_action text,p_hold uuid,p_session text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 if not exists(select 1 from pothead_private.commerce_control where singleton and checkout_enabled and worker_enabled) or not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_CHECKOUT_DISABLED';end if;
 if p_hold is null then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 if p_action='begin' and p_session is null then return pothead_private.payment_begin_create(p_hold);
 elsif p_action='attach' and p_session is not null and length(p_session)<=200 then return pothead_private.payment_attach_session(p_hold,p_session);
 else raise exception 'PH_INVALID_WORKER_REQUEST';end if;
end $$;
create function public.pothead_checkout_worker(p_action text,p_hold uuid,p_session text) returns jsonb
language sql volatile security invoker set search_path='' as $$ select pothead_private.checkout_worker(p_action,p_hold,p_session); $$;
revoke all on function pothead_private.preview_checkout_reserve(uuid,uuid,uuid,jsonb),public.pothead_preview_checkout_reserve(uuid,uuid,uuid,jsonb),pothead_private.checkout_worker(text,uuid,text),public.pothead_checkout_worker(text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.preview_checkout_reserve(uuid,uuid,uuid,jsonb),public.pothead_preview_checkout_reserve(uuid,uuid,uuid,jsonb) to authenticated;
grant execute on function pothead_private.checkout_worker(text,uuid,text),public.pothead_checkout_worker(text,uuid,text) to service_role;
commit;
