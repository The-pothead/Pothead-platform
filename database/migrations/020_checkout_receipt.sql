-- PH-033E1: protected storefront confirmation; no public guest permissions.
begin;
create function pothead_private.checkout_receipt(p_hold uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('reservationId',h.id,'state',h.state,'phase',h.phase,'sessionId',h.session_id,
 'receipt',case when h.state='converted' then jsonb_build_object('orderId',o.id,'status',o.status,'quantity',o.quantity_potatoes,'subtotalCents',o.subtotal_cents,'drop',d.label,'pickupStartsAt',s.starts_at,'pickupEndsAt',s.ends_at,'lines',(select coalesce(jsonb_agg(jsonb_build_object('name',l.menu_name_snapshot,'quantity',l.quantity_potatoes,'unitCents',l.unit_price_cents) order by l.menu_item_id),'[]'::jsonb) from pothead_private.order_lines l where l.order_id=o.id)) else null end)
 from pothead_private.payment_holds h left join pothead_private.orders o on o.id=h.converted_order_id join pothead_private.drops d on d.id=h.drop_id join pothead_private.pickup_slots s on s.id=h.slot_id where h.id=p_hold;
$$;
create function pothead_private.checkout_status_worker(p_hold uuid,p_facts jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare h pothead_private.payment_holds%rowtype; r jsonb; q jsonb;
begin
 if not exists(select 1 from pothead_private.preview_gate where enabled) or not exists(select 1 from pothead_private.commerce_control where singleton and worker_enabled) then raise exception 'PH_COMMERCE_WORKER_DISABLED';end if;
 if p_hold is null then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
 select * into h from pothead_private.payment_holds where id=p_hold;
 if not found then return null;end if;
 if p_facts is not null then
  if h.phase<>'attached' or h.session_id is null or jsonb_typeof(p_facts)<>'object' or pg_column_size(p_facts)>8192 then raise exception 'PH_INVALID_WORKER_REQUEST';end if;
  r:=pothead_private.apply_test_payment_observation(h.id,'reconcile_return_'||replace(gen_random_uuid()::text,'-',''),h.session_id,p_facts);
 end if;
 q:=pothead_private.checkout_receipt(p_hold);
 return q||jsonb_build_object('decision',r->>'decision');
end $$;
create function public.pothead_checkout_status_worker(p_hold uuid,p_facts jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.checkout_status_worker(p_hold,p_facts); $$;
revoke all on function pothead_private.checkout_receipt(uuid),pothead_private.checkout_status_worker(uuid,jsonb),public.pothead_checkout_status_worker(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function pothead_private.checkout_status_worker(uuid,jsonb),public.pothead_checkout_status_worker(uuid,jsonb) to service_role;
commit;
