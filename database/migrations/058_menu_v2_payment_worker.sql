-- PH-050M3: isolated service-only payment orchestration, disabled by default.
begin;
alter table pothead_private.menu_v2_rehearsal_control add column payment_enabled boolean not null default false;
create function pothead_private.menu_v2_payment_worker(p_action text,p_drop uuid,p_id uuid,p_payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare r pothead_private.menu_v2_order_rehearsals%rowtype;h pothead_private.menu_v2_stock_holds%rowtype;p pothead_private.menu_v2_payment_quotes%rowtype;o pothead_private.menu_v2_payment_outcomes%rowtype;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) then raise exception 'PH_PREVIEW_DISABLED';end if;
 if p_id is null or p_drop is null or p_action is null or p_action not in ('read','stage','begin','attach','reconcile') then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 if p_action in ('stage','begin') and not exists(select 1 from pothead_private.menu_v2_rehearsal_control where singleton and enabled and payment_enabled) then raise exception 'PH_V2_PAYMENT_DISABLED';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,505055));
 perform 1 from pothead_private.drops where id=p_drop for update;
 select * into r from pothead_private.menu_v2_order_rehearsals where id=p_id and drop_id=p_drop;
 if not found then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
 select * into strict h from pothead_private.menu_v2_stock_holds where id=p_id;
 select * into p from pothead_private.menu_v2_payment_quotes where reservation_id=p_id;
 select * into o from pothead_private.menu_v2_payment_outcomes where reservation_id=p_id;
 if p_action='read' then
  if p_payload is not null then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
  return jsonb_build_object('id',p_id,'state',case when o.outcome='paid' then 'paid' when o.outcome='expired_unpaid' then 'expired_unpaid' when h.state='released' then 'released' when p.phase is null then 'reserved' else p.phase end,'stored',case when p.reservation_id is null then null else to_jsonb(p) end,'quote',r.quote,'kitchen',r.kitchen);
 end if;
 if p_action='stage' then
  if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload))<>2 or not(p_payload ?& array['amounts','origin']) or o.reservation_id is not null then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
  return pothead_private.menu_v2_stage_payment(p_id,p_drop,p_payload->'amounts',p_payload->>'origin');
 elsif p_action='begin' then
  if p_payload is not null or o.reservation_id is not null then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
  return pothead_private.menu_v2_begin_payment(p_id,p_drop);
 elsif p_action='attach' then
  if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload))<>1 or not(p_payload?'session') or o.reservation_id is not null then raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';end if;
  return pothead_private.menu_v2_attach_payment(p_id,p_drop,p_payload->>'session');
 elsif p_action='reconcile' then
  return pothead_private.menu_v2_reconcile_payment(p_id,p_drop,p_payload);
 end if;
 raise exception 'PH_INVALID_V2_PAYMENT_QUOTE';
end $$;
create function public.pothead_menu_v2_payment_worker(p_action text,p_drop uuid,p_id uuid,p_payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$select pothead_private.menu_v2_payment_worker(p_action,p_drop,p_id,p_payload);$$;
revoke all on function pothead_private.menu_v2_payment_worker(text,uuid,uuid,jsonb),public.pothead_menu_v2_payment_worker(text,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.menu_v2_payment_worker(text,uuid,uuid,jsonb),public.pothead_menu_v2_payment_worker(text,uuid,uuid,jsonb) to service_role;
commit;
