-- PH-033E2: reflect verified refunds separately from fulfillment.
begin;
create or replace function pothead_private.checkout_receipt(p_hold uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('reservationId',h.id,'state',h.state,'phase',h.phase,'sessionId',h.session_id,
 'receipt',case when h.state='converted' then jsonb_build_object('orderId',o.id,'status',o.status,'quantity',o.quantity_potatoes,'subtotalCents',o.subtotal_cents,'refundedCents',r.refunded,'netPaidCents',o.subtotal_cents-r.refunded,'pendingRefundCents',r.outstanding,'drop',d.label,'pickupStartsAt',s.starts_at,'pickupEndsAt',s.ends_at,'lines',(select coalesce(jsonb_agg(jsonb_build_object('name',l.menu_name_snapshot,'quantity',l.quantity_potatoes,'unitCents',l.unit_price_cents) order by l.menu_item_id),'[]'::jsonb) from pothead_private.order_lines l where l.order_id=o.id)) else null end)
 from pothead_private.payment_holds h left join pothead_private.orders o on o.id=h.converted_order_id join pothead_private.drops d on d.id=h.drop_id join pothead_private.pickup_slots s on s.id=h.slot_id cross join lateral (select coalesce(sum(amount_cents) filter(where state='succeeded'),0) refunded,coalesce(sum(amount_cents) filter(where state not in ('succeeded','failed','canceled')),0) outstanding from pothead_private.refund_requests where order_id=o.id) r where h.id=p_hold;
$$;
commit;
