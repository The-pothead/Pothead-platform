-- PH-034C: connect existing authorized scheduler and owner read model.
begin;
create or replace function pothead_private.edge_authorize(p_action text,p_digest text) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare c pothead_private.commerce_control%rowtype;
begin
 select * into c from pothead_private.commerce_control where singleton;
 if not found or not c.worker_enabled or not exists(select 1 from pothead_private.preview_gate where enabled) then return false;end if;
 if p_action='webhook' then return p_digest is null and c.edge_webhook_enabled;end if;
 if p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or c.edge_scheduler_digest is distinct from p_digest then return false;end if;
 if p_action='probe' then return true;end if;
 if not c.edge_scheduler_enabled then return false;end if;
 if p_action='tick' then return true;end if;
 if p_action='refund' then return c.refund_worker_enabled;end if;
 if p_action='audit' then return c.external_audit_enabled;end if;
 if p_action='work' then
 return exists(select 1 from pothead_private.payment_jobs j where j.state='queued' and j.due_at<=clock_timestamp() or j.state='running' and j.lease_until<=clock_timestamp())
 or exists(select 1 from pothead_private.payment_holds h where h.state='held' and (h.phase='attached' or h.expires_epoch<=extract(epoch from clock_timestamp())) and not exists(select 1 from pothead_private.payment_jobs j where j.hold_id=h.id and j.state in ('queued','running','review')))
 or (c.refund_worker_enabled and (exists(select 1 from pothead_private.refund_jobs j where j.state='queued' and j.due_at<=clock_timestamp() or j.state='running' and j.lease_until<=clock_timestamp()) or exists(select 1 from pothead_private.refund_requests r where r.state in ('requested','submitting','pending','requires_action') and not exists(select 1 from pothead_private.refund_jobs j where j.request_id=r.id))));
 end if;
 return false;
end $$;
create or replace function pothead_private.preview_payments(p_drop uuid,p_offset integer) returns jsonb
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
 exists(select 1 from pothead_private.refund_requests r where r.order_id=o.id and r.state not in ('succeeded','failed','canceled')) or exists(select 1 from pothead_private.refund_requests r join pothead_private.refund_observations x on x.request_id=r.id where r.order_id=o.id and x.outcome='manual_review') or exists(select 1 from pothead_private.external_audit_jobs a where a.hold_id=h.id and a.review_latched) as blocked
 from scoped h join pothead_private.orders o on o.id=h.converted_order_id where h.state='converted' and o.mode='stripe_test'
 ), refunds as materialized(select r.* from pothead_private.refund_requests r join paid p on p.order_id=r.order_id),
 jobs as materialized(select j.* from pothead_private.payment_jobs j join scoped h on h.id=j.hold_id where j.state='review'),
 observations as materialized(select x.* from pothead_private.refund_observations x join refunds r on r.id=x.request_id where x.outcome='manual_review')
 select jsonb_build_object(
 'external_reviews',pothead_private.preview_external_reviews(p_drop,p_offset),
 'approval_enabled',(select refund_approval_enabled from pothead_private.commerce_control where singleton),
 'summary',jsonb_build_object('held',(select count(*) from scoped where state='held'),'held_potatoes',(select coalesce(sum(quantity),0) from scoped where state='held'),'held_cents',(select coalesce(sum(subtotal_cents),0) from scoped where state='held'),'paid_cents',(select coalesce(sum(subtotal_cents),0) from paid),'refunded_cents',(select coalesce(sum(refunded),0) from paid),'outstanding_refund_cents',(select coalesce(sum(outstanding),0) from paid),'review_jobs',(select count(*) from jobs),'refund_reviews',(select count(*) from observations)),
 'hold_count',(select count(*) from scoped),'paid_count',(select count(*) from paid),'refund_count',(select count(*) from refunds),'job_count',(select count(*) from jobs),'observation_count',(select count(*) from observations),
 'unknown_hold_review_count',(select count(*) from pothead_private.payment_jobs j where state='review' and not exists(select 1 from pothead_private.payment_holds h where h.id=j.hold_id)),
 'holds',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select id,state,phase,quantity,subtotal_cents,expires_epoch,converted_order_id from scoped order by created_epoch desc,id limit 25 offset p_offset) a),
 'paid',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select *,greatest(0,subtotal_cents-refunded-outstanding) as refundable_cents from paid order by order_id limit 25 offset p_offset) a),
 'refunds',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select r.id,r.order_id,r.amount_cents,r.cancel_order,r.state,r.reason,r.created_at,j.state as worker_state,j.result_code as worker_result from refunds r left join pothead_private.refund_jobs j on j.request_id=r.id order by r.created_at desc,r.id limit 25 offset p_offset) a),
 'review_jobs',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select id,hold_id,kind,result_code,attempts from jobs order by created_at desc,id limit 25 offset p_offset) a),
 'refund_reviews',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from (select event_id,request_id,outcome,observed_at from observations order by observed_at desc,event_id limit 25 offset p_offset) a)
 ) into result;
 return result;
end $$;


commit;
