-- Read-only aggregate diagnostics. Verify connected project is Pothead-preview before use.
-- Do not select shared pg_net headers, payloads, Vault contents or credential digests.
select clock_timestamp() as checked_at,
 (select count(*) from vault.secrets where name='pothead_preview_edge_scheduler') as legacy_vault_entries,
 (select edge_scheduler_digest is not null from pothead_private.commerce_control where singleton) as legacy_digest_configured,
 (select count(*) from net.http_request_queue) as shared_queue_count,
 (select count(*) from net._http_response where created>clock_timestamp()-interval '1 hour') as shared_response_count_1h,
 (select count(*) from pothead_private.payment_jobs where state in ('queued','running','review')) as legacy_payment_outstanding,
 (select count(*) from pothead_private.payment_jobs where state='review') as legacy_payment_review,
 (select count(*) from pothead_private.payment_jobs where state='queued' and due_at<=clock_timestamp()) as legacy_payment_due,
 (select count(*) from pothead_private.payment_jobs where state='running' and lease_until<=clock_timestamp()) as legacy_payment_expired,
 (select count(*) from pothead_private.refund_jobs where state in ('queued','running','review')) as legacy_refund_outstanding,
 (select count(*) from cron.job where jobname='pothead-preview-commerce' and active and schedule='*/5 * * * *' and username='postgres' and command='select pothead_private.dispatch_edge(false);') as exact_legacy_job,
 (select count(*) from cron.job_run_details d join cron.job j on j.jobid=d.jobid where j.jobname='pothead-preview-commerce' and d.start_time>clock_timestamp()-interval '1 hour' and d.status='failed') as legacy_dispatch_failures_1h;
