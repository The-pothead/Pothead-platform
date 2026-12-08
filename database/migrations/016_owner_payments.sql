-- PH-032B: owner-only test payment read model and gated refund approval.
begin;
create table pothead_private.commerce_control(singleton boolean primary key default true check(singleton),refund_approval_enabled boolean not null default false);
insert into pothead_private.commerce_control default values;
alter table pothead_private.commerce_control enable row level security;
revoke all on pothead_private.commerce_control from public,anon,authenticated,service_role;
create function pothead_private.preview_payments(p_drop uuid,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform pothead_private.preview_require_owner();
 if p_drop is null or not exists(select 1 from pothead_private.drops where id=p_drop) or p_offset is null or p_offset not between 0 and 1000000 then raise exception 'PH_INVALID_PAYMENT_FILTER';end if;
 with scoped as materialized(select * from pothead_private.payment_holds where drop_id=p_drop),
 paid as materialized(
 select h.id as hold_id,o.id as order_id,o.status,o.quantity_potatoes,o.subtotal_cents,
 coalesce((select sum(r.amount_cents) from pothead_private.refund_requests r where r.order_id=o.id and r.state='succeeded'),0) as refunded,
 coalesce((select sum(r.amount_cents) from pothead_private.refund_requests r where r.order_id=o.id and r.state not in ('succeeded','failed','canceled')),0) as outstanding,
 exists(select 1 from pothead_private.refund_requests r where r.order_id=o.id and r.state not in ('succeeded','failed','canceled')) or exists(select 1 from pothead_private.refund_requests r join pothead_private.refund_observations x on x.request_id=r.id where r.order_id=o.id and x.outcome='manual_review') as blocked
 from scoped h join pothead_private.orders o on o.id=h.converted_order_id where h.state='converted' and o.mode='stripe_test'
 ), refunds as materialized(select r.* from pothead_private.refund_requests r join paid p on p.order_id=r.order_id),
 jobs as materialized(select j.* from pothead_private.payment_jobs j join scoped h on h.id=j.hold_id where j.state='review'),
 observations as materialized(select x.* from pothead_private.refund_observations x join refunds r on r.id=x.request_id where x.outcome='manual_review')
 select jsonb_build_object(
 'approval_enabled',(select refund_approval_enabled from pothead_private.commerce_control where singleton),
 'summary',jsonb_build_object('held',(select count(*) from scoped where state='held'),'held_potatoes',(select coalesce(sum(quantity),0) from scoped where state='held'),'held_cents',(select coalesce(sum(subtotal_cents),0) from scoped where state='held'),'paid_cents',(select coalesce(sum(subtotal_cents),0) from paid),'refunded_cents',(select coalesce(sum(refunded),0) from paid),'outstanding_refund_cents',(select coalesce(sum(outstanding),0) from paid),'review_jobs',(select count(*) from jobs),'refund_reviews',(select count(*) from observations)),
 'hold_count',(select count(*) from scoped),'paid_count',(select count(*) from paid),'refund_count',(select count(*) from refunds),'job_count',(select count(*) from jobs),'observation_count',(select count(*) from observations),
 'unknown_hold_review_count',(select count(*) from pothead_private.payment_jobs j where state='review' and not exists(select 1 from pothead_private.payment_holds h where h.id=j.hold_id)),
 'holds',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select id,state,phase,quantity,subtotal_cents,expires_epoch,converted_order_id from scoped order by created_epoch desc,id limit 25 offset p_offset) a),
 'paid',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select *,greatest(0,subtotal_cents-refunded-outstanding) as refundable_cents from paid order by order_id limit 25 offset p_offset) a),
 'refunds',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select id,order_id,amount_cents,cancel_order,state,reason,created_at from refunds order by created_at desc,id limit 25 offset p_offset) a),
 'review_jobs',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select id,hold_id,kind,result_code,attempts from jobs order by created_at desc,id limit 25 offset p_offset) a),
 'refund_reviews',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select event_id,request_id,outcome,observed_at from observations order by observed_at desc,event_id limit 25 offset p_offset) a)
 ) into result;
 return result;
end $$;
create function pothead_private.preview_approve_refund(p_id uuid,p_order uuid,p_amount bigint,p_cancel boolean,p_reason text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare q jsonb;
begin
 perform pothead_private.preview_require_owner();
 if not exists(select 1 from pothead_private.commerce_control where singleton and refund_approval_enabled) then raise exception 'PH_REFUND_APPROVAL_DISABLED';end if;
 q:=pothead_private.approve_test_refund(p_id,p_order,p_amount,p_cancel,p_reason);
 return jsonb_build_object('requestId',q->'requestId','orderId',q->'orderId','amountCents',q->'amountCents','state',q->'state','cancelOrder',q->'cancelOrder');
end $$;
create function public.pothead_preview_payments(p_drop uuid,p_offset integer) returns jsonb language sql stable security invoker set search_path='' as $$ select pothead_private.preview_payments(p_drop,p_offset); $$;
create function public.pothead_preview_approve_refund(p_id uuid,p_order uuid,p_amount bigint,p_cancel boolean,p_reason text) returns jsonb language sql volatile security invoker set search_path='' as $$ select pothead_private.preview_approve_refund(p_id,p_order,p_amount,p_cancel,p_reason); $$;
revoke all on function pothead_private.preview_payments(uuid,integer),pothead_private.preview_approve_refund(uuid,uuid,bigint,boolean,text),public.pothead_preview_payments(uuid,integer),public.pothead_preview_approve_refund(uuid,uuid,bigint,boolean,text) from public,anon,authenticated,service_role;
grant execute on function pothead_private.preview_payments(uuid,integer),pothead_private.preview_approve_refund(uuid,uuid,bigint,boolean,text),public.pothead_preview_payments(uuid,integer),public.pothead_preview_approve_refund(uuid,uuid,bigint,boolean,text) to authenticated;
commit;
