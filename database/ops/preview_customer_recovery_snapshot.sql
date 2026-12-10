-- Read-only operator snapshot. Run ONLY in Pothead-preview (yozgttytfcfornpsxcie)
-- after independently verifying the project. Requires privileged operator context.
-- No credentials, raw job identifiers, command bodies, provider calls or writes.
-- Missing row, missing schema or denied query is UNKNOWN, not healthy.
select clock_timestamp() as checked_at, j.active,j.schedule,j.username='postgres' as expected_owner,j.command='select pothead_scheduler_private.menu_v2_tick(false);' as expected_command,
 h.last_success_at,h.last_result,h.last_http_status,h.consecutive_failures,h.next_allowed_at,h.probe_verified,h.last_completed,h.last_reviews,h.last_failed,
 b.started_seq,b.completed_seq,b.last_outcome,b.last_success_at as heartbeat_success_at,
 (select count(*) from pothead_private.menu_v2_customer_payment_jobs where state in ('queued','running','review')) as outstanding,
 (select count(*) from pothead_private.menu_v2_customer_payment_jobs where state='review') as review,
 (select count(*) from pothead_private.menu_v2_customer_payment_jobs where state='running' and lease_until<=clock_timestamp()) as expired_leases,
 (select count(*) from pothead_private.menu_v2_customer_allocations where state='held') as held,
 (select count(*) from cron.job_run_details d where d.jobid=j.jobid and d.start_time>clock_timestamp()-interval '1 hour' and d.status='failed') as dispatch_failures_1h
 from cron.job j cross join pothead_scheduler_private.menu_v2_health h cross join pothead_private.menu_v2_customer_recovery_heartbeat b
 where j.jobname='pothead-preview-menu-v2-reconciliation' and h.singleton and b.singleton;
