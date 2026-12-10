-- PH-051E: narrowly scoped internal customer payment dispatch.
-- No browser grants. Only a server possessing the preview service secret can call this.
begin;
create function pothead_private.menu_v2_customer_payment_read(p_id uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare a pothead_private.menu_v2_customer_allocations%rowtype;r pothead_private.menu_v2_customer_reservations%rowtype;p pothead_private.menu_v2_customer_payment_quotes%rowtype;o pothead_private.menu_v2_customer_payment_outcomes%rowtype;state text;
begin
 select * into a from pothead_private.menu_v2_customer_allocations where id=p_id;
 if not found then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 select * into strict r from pothead_private.menu_v2_customer_reservations where id=p_id;
 select * into p from pothead_private.menu_v2_customer_payment_quotes where reservation_id=p_id;
 select * into o from pothead_private.menu_v2_customer_payment_outcomes where reservation_id=p_id;
 if a.state='consumed' then
  if o.outcome is distinct from 'paid' or not exists(select 1 from pothead_private.menu_v2_customer_test_paid where reservation_id=p_id) then raise exception 'PH_PAYMENT_REVIEW';end if;
  state:='paid';
 elsif a.state='released' then
  if o.outcome='expired_unpaid' then state:='expired_unpaid';
  elsif o.outcome is null and (p.reservation_id is null or p.phase='unstarted') then state:='released';
  else raise exception 'PH_PAYMENT_REVIEW';end if;
 else
  if o.outcome is not null then raise exception 'PH_PAYMENT_REVIEW';end if;
  state:=coalesce(p.phase,'reserved');
 end if;
 return jsonb_build_object('id',p_id,'state',state,'stored',case when p.reservation_id is null then null else to_jsonb(p) end,'quote',r.quote,'kitchen',r.kitchen);
end $$;

-- All customer operations require proof of ownership; even the read uses the same lock.
create function pothead_private.menu_v2_customer_payment_worker(p_action text,p_session uuid,p_digest text,p_id uuid,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 if p_action is null or p_action not in ('read','stage','begin','cancel') then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 if p_action='stage' then
  if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>140000 or not(p_payload ?& array['amounts','origin']) or (select count(*) from jsonb_object_keys(p_payload))<>2 or p_payload->>'origin' is distinct from 'https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app' then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
  return pothead_private.menu_v2_customer_stage_payment(p_session,p_digest,p_id,p_payload->'amounts',p_payload->>'origin');
 end if;
 if p_payload is not null then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
 if p_action='begin' then return pothead_private.menu_v2_customer_begin_payment(p_session,p_digest,p_id);end if;
 if p_action='cancel' then return pothead_private.menu_v2_customer_cancel_unsent(p_session,p_digest,p_id);end if;
 perform pothead_private.menu_v2_customer_payment_owner(p_session,p_digest,p_id);
 return pothead_private.menu_v2_customer_payment_read(p_id);
end $$;
-- Separate server-only settlement path: recovery must not depend on an active browser cookie
-- or creation flags. Callers must obtain provider evidence independently of event/browser data.
create function pothead_private.menu_v2_customer_settlement_worker(p_action text,p_id uuid,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare r jsonb;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 if p_action='read' then
  if p_payload is not null then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
  r:=pothead_private.menu_v2_customer_payment_read(p_id);
  -- Return only provider quote/state, never kitchen notes or customer request.
  return jsonb_build_object('id',r->'id','state',r->'state','stored',r->'stored');
 elsif p_action='attach' then
  if jsonb_typeof(p_payload) is distinct from 'object' or not(p_payload?'session') or (select count(*) from jsonb_object_keys(p_payload))<>1 then raise exception 'PH_INVALID_CUSTOMER_PAYMENT';end if;
  return pothead_private.menu_v2_customer_attach_payment(p_id,p_payload->>'session');
 elsif p_action='reconcile' then
  return pothead_private.menu_v2_customer_reconcile_payment(p_id,p_payload);
 end if;
 raise exception 'PH_INVALID_CUSTOMER_PAYMENT';
end $$;
create function public.pothead_menu_v2_customer_payment_worker(p_action text,p_session uuid,p_digest text,p_id uuid,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_payment_worker(p_action,p_session,p_digest,p_id,p_payload);$$;
create function public.pothead_menu_v2_customer_settlement_worker(p_action text,p_id uuid,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_customer_settlement_worker(p_action,p_id,p_payload);$$;
revoke all on function pothead_private.menu_v2_customer_payment_read(uuid),pothead_private.menu_v2_customer_payment_worker(text,uuid,text,uuid,jsonb),public.pothead_menu_v2_customer_payment_worker(text,uuid,text,uuid,jsonb),pothead_private.menu_v2_customer_settlement_worker(text,uuid,jsonb),public.pothead_menu_v2_customer_settlement_worker(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_customer_payment_worker(text,uuid,text,uuid,jsonb),public.pothead_menu_v2_customer_payment_worker(text,uuid,text,uuid,jsonb),pothead_private.menu_v2_customer_settlement_worker(text,uuid,jsonb),public.pothead_menu_v2_customer_settlement_worker(text,uuid,jsonb) to service_role;
commit;
