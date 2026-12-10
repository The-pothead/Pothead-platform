-- Read-only aggregate legacy review evidence. Pothead-preview only.
-- Never return hold IDs, Stripe session IDs, raw scans, secrets or contact data.
select j.kind,j.result_code,j.attempts,h.state as hold_state,h.phase as hold_phase,
 h.session_id is not null as attached,h.converted_order_id is not null as converted_order,
 h.payment_intent_id is not null as payment_intent,
 coalesce(s.outcome,'not_scanned') as discovery_outcome,s.complete,s.matches,
 count(*) as jobs,sum(h.quantity) as held_potatoes,sum(h.subtotal_cents) as held_quote_cents,
 min(s.checked_at) as first_checked,max(s.checked_at) as last_checked
from pothead_private.payment_jobs j
join pothead_private.payment_holds h on h.id=j.hold_id
left join pothead_private.unknown_creation_scans s on s.job_id=j.id
where j.state='review'
group by 1,2,3,4,5,6,7,8,9,10,11 order by 1,2,9;
select count(*) as total,count(*) filter(where review_latched) as review_latched,
 count(*) filter(where due_at<=clock_timestamp() and (lease_until is null or lease_until<=clock_timestamp()) and not review_latched) as due_unlatched
from pothead_private.external_audit_jobs;
select 'email_rehearsal' as subsystem,state,count(*) from pothead_private.notification_rehearsal_jobs group by state
union all select 'email_test_send',state,count(*) from pothead_private.notification_test_outbox group by state
union all select 'sms_rehearsal',state,count(*) from pothead_private.sms_rehearsal_jobs group by state
union all select 'waitlist_test_send',state,count(*) from pothead_private.waitlist_test_outbox group by state order by 1,2;
