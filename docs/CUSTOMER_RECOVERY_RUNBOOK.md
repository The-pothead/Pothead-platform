# PH-051 customer recovery — supervised preview runbook

## PH-053K.7 fresh installation candidate (do not run on current preview)

- `database/ops/preview_customer_scheduler_install.sql` is a psql wrapper for a fresh, explicitly authorized preview install only. Verify project identity independently; acknowledgement is not an identity check. Requires existing private schema with http 1.6, pg_cron 1.6.4 and Vault 0.3.2; do not move or drop any existing extension. Require recovery/refund gates off, no existing scheduler/health/function and operator postgres. Never execute this on the current healthy preview or production. It creates the exact corrected scheduler and inactive cron row atomically without reading/provisioning credentials or invoking the worker. Core positive install, negative guard and cooldown/restart tests passed in isolated CI at 59040ca. Fresh hosted wrapper/extension install and actual outage drill remain unverified. Prepare extensions and Vault separately with approval; do not place tokens in SQL text. Activation/probe, backup and actual disaster drill require separate authorization. For rollback, leave scheduler inactive and preserve health/ledgers/credentials; do not drop shared extensions.

## PH-053K.1 urgent compatibility correction

The original database scheduler rejected a successful tick reporting two payment completions. PH-053K.3 corrected the installed preview function after owner authorization and passing CI; exact source parity except the 0–2 completion bound and unchanged gates/cron/permissions verified. Owner subsequently reactivated the flag; six V13 natural ticks passed through 04:22 UTC. Flag value owner-confirmed; loaded two-job proof remains outstanding. Do not assume idle success establishes loaded scheduler compatibility. If the scheduler reports worker_review or probe_required, inspect queue/health and require supervised recovery; do not bypass it.

## PH-053J.10 current worker verification (supersedes historical capacity statements below)

- Preview V13 uses the approved V10 source; owner reported exact bounded batch flag enabled. Up to two sequential payment jobs per scheduled tick if time permits, default/off one. Refund remains at most one. 55s scheduler HTTP timeout; opt-in payment path 45s budget, 5s per-request cap and 30s remaining admission reserve. No live capacity claim.
- Run the read-only `database/ops/preview_customer_recovery_snapshot.sql` ONLY against verified Pothead-preview, using a privileged operator session. No rows/error means unknown, not healthy. Inspect exact command and owner booleans, scheduler HTTP status and success age, cooldown, heartbeat, queue and lease counts. A healthy idle tick does not establish loaded throughput or independent alert delivery.
- At 03:56 UTC on Dec 10 (21:56 CT Dec 9), scheduler and heartbeat were healthy, 1201 starts/completions, zero outstanding/held. If unexpected failure follows bounded activation, owner can remove/set only `POTHEAD_MENU_V2_CUSTOMER_BOUNDED_BATCH_ENABLED=false`; verify subsequent natural ticks. Never bypass cooldown, change existing payment gates, or manually edit ledgers. Exact source rollback is documented in PH-053J.6; separately authorize before deploying.
- Independent alerting remains on hold. These manual diagnostics do not replace independent monitoring.

## PH-052E preview scheduler — current operational configuration

Installed in Pothead-preview (`yozgttytfcfornpsxcie`) only on December 8, 2026 after explicit authorization. The separate legacy five-minute commerce scheduler is unchanged. No production changes or refund submission authorized.

- Job `pothead-preview-menu-v2-reconciliation` runs `* * * * *` as postgres and invokes `pothead_scheduler_private.menu_v2_tick(false)`.
- The isolated schema `pothead_scheduler_private` has no schema, function, or health-table access for anon, authenticated, or service_role. The synchronous HTTP extension is installed there instead of putting bearer credentials in the shared pg_net request queue.
- Vault secret name: `pothead_menu_v2_customer_worker`. The value is entered directly by the operator in Vault and must match the separate Edge worker credential. Never print it, copy it into SQL text, or commit it.
- The function uses an advisory transaction lock, bounded connection/request timeouts, an eight-minute cooldown for uncertain transport failures, and the existing worker's independent job leases. The endpoint is pinned to the preview project. A database recovery-disabled or refund-enabled gate blocks scheduled calls. The credential probe must pass with Edge enabled and refund submission disabled before activation.
- Private health row: `pothead_scheduler_private.menu_v2_health` tracks last check, success, status, failure count and bounded worker counters, never raw responses or credentials. Monitor this row and `cron.job_run_details`; a successful Cron SQL invocation alone does not prove the HTTPS worker succeeded. External alert delivery is not installed.
- Manual probe: `select pothead_scheduler_private.menu_v2_tick(true);` Expected `probe_ok`. Manual guarded test: `select pothead_scheduler_private.menu_v2_tick(false);` Expected `tick_ok`.
- Disable only this scheduler if needed: `select cron.alter_job(job_id:=jobid,active:=false) from cron.job where jobname='pothead-preview-menu-v2-reconciliation';` Never disable legacy jobs. Before reactivation, confirm no unresolved payment obligations, inspect health and queue, re-probe credentials and verify gates. Do not bypass a cooldown or manual review.
- Initial authenticated probe and guarded manual invocation passed (HTTP 200, no failures or reviews). Cron activated; scheduled execution and automatic paid-order acceptance require separate verification. Refund submission remains disabled.

The previous external-runner instructions below describe the historical design and are not the installed scheduler. Do not configure a second recurring runner alongside this job.


## PH-052B transport update — supersedes direct Vercel worker instructions below

The Vercel preview uses deployment protection. Do not disable it, place a bypass token in a Stripe URL, or modify the existing legacy webhook. Use the dedicated, not-yet-deployed Supabase function `pothead-customer-sandbox` in Pothead-preview only. It reuses the tested customer payment/refund workers and verifies Stripe signatures or a separate worker bearer credential before any durable operation. Deploy only after CI and explicit preview edge deployment approval; disable platform JWT verification solely for this signature/capability-authenticated function. The production project and legacy edge functions must not be changed.

Configure secrets directly in the preview Supabase dashboard (do not paste values into chat): `POTHEAD_MENU_V2_CUSTOMER_WEBHOOK_SECRET` from the dedicated Stripe test endpoint, `POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET` as a separate random 32-byte lowercase hex value. Reuse the existing preview Stripe test key and built-in Supabase credentials. `POTHEAD_MENU_V2_CUSTOMER_EDGE_ENABLED` and `POTHEAD_MENU_V2_CUSTOMER_REFUND_ENABLED` must remain absent/false until explicitly approved. Vercel branch customer ordering/payment/recovery/refund flags were created as false, with no production target. All database customer gates remain disabled. No new Stripe webhook, edge deployment or scheduler is installed.

New webhook and worker URL: `https://yozgttytfcfornpsxcie.supabase.co/functions/v1/pothead-customer-sandbox`. Subscribe the new test endpoint to checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed only. Leave the legacy endpoint intact. Configure the new endpoint immediately before supervised acceptance so it does not accumulate avoidable delivery failures while gates are disabled.

Use the updated external runner with worker credential injected by the scheduler secret manager: `node scripts/customer-recovery-tick.mjs probe` (safe read-only credential check with gates off); after separate activation and supervision authorization, `node scripts/customer-recovery-tick.mjs tick` with scheduler opt-in. The runner is pinned to the Supabase preview endpoint and logs only diagnostic booleans/status. Probe does not verify the Stripe signing secret against an actual Stripe delivery; verify that during supervised webhook acceptance. Never install production or legacy credentials here.


## Deployment boundaries

- Canonical preview: https://the-pothead-git-ph-050-menu-v2-builder-v-and-l.vercel.app
- Supabase project: `yozgttytfcfornpsxcie` only.
- Stripe: pinned test account; never use live keys.
- Production alias, project and existing legacy payment controls must remain unchanged.
- This document and the scheduler script do not install a scheduler or enable gates.

## Acceptance prerequisites

1. Confirm latest PR #7 application, schema and isolated browser workflows are green.
2. Obtain explicit authorization for unapplied migrations 064–079 in Pothead-preview only. Verify migration history, take a backup or appropriate restore point, and leave customer/payment/recovery/refund creation disabled.
3. Verify the preview branch and environment scopes; do not copy or expose secrets in logs. Configure the independent customer webhook signing secret and a random 32-byte worker secret in the preview branch only. Subscribe only the customer-test webhook endpoint to the supported checkout.session events in the pinned Stripe test account.
4. Confirm preview deployment access and scheduler network access. If deployment protection is active, use a deliberately scoped authorized access method; do not disable protection globally.
5. Obtain explicit approval to activate the recovery gate and supervised test-only customer, payment and refund gates. Do not enable nonzero tax candidates. Publish a fresh dedicated test drop with a saved fictional zero-tax policy.
6. Exercise a manual tick using the script below, then separately authorize an external scheduler with a one-minute cadence and no overlap. Monitor failed invocations; configure alerting with no secret or customer data.

## External scheduler entrypoint

Use Node.js 22 or newer, the reviewed branch's script and the scheduler's secret manager. Set `POTHEAD_MENU_V2_CUSTOMER_SCHEDULER_ENABLED=true` and inject `POTHEAD_MENU_V2_CUSTOMER_WORKER_SECRET` without printing it. Execute:

```sh
node scripts/customer-recovery-tick.mjs
```

The script is pinned to the canonical preview host; it makes one bounded authenticated POST to each internal worker and exits nonzero on HTTP failures, uncertainty or newly reported review results. No production URL or browser credentials are accepted. The payment worker processes at most one job per tick; the refund worker processes at most one job. Tune cadence only after measuring queue latency and provider limits. A successful tick is not proof the whole backlog is resolved. This is an external runner contract, not a deployed Vercel Cron schedule.

## Owner exception handling

Open Owner > Payments > Customer payment recovery. Refresh for outstanding jobs and review count. For a retry-exhausted known attached payment or refund, the owner may authorize one additional bounded read-only recovery cycle; requests are audited and duplicate requests do not reset the budget. Unknown provider creation, contradictory evidence and repeated exhaustion remain manual-review cases. Compare the original reservation reference, stored provider records and Stripe test dashboard; never create a replacement charge or refund to clear an uncertain record. The UI cannot force paid, released, refunded or collected state. Do not manually change private ledgers.

## Acceptance matrix

- Paid custom order: verify exact subtotal, pickup slot, provider evidence, one paid order and one consumed allocation.
- Interrupted Stripe return: verify the webhook and recovery tick settle independently of the browser.
- Abandoned unsent reservation: verify only eligible never-submitted holds release after the provisional timeout.
- Unknown session creation: verify review case and no release.
- Refund: explicitly approve a full test refund for a confirmed but not preparing order; exercise the worker, check original paid history, verified refund, net collections and customer status.
- Duplicate events, overlapping ticks, lost responses: verify no duplicate order or refund.
- Receipt access: recover on a separate browser with the private code, without acquiring checkout permission.
- Shutdown: close test drop; disable new customer/payment/refund creation in both application and database while allowing necessary recovery; verify unresolved obligations before disabling recovery. Leave production unchanged.

## Outstanding decisions

Nonzero tax configuration and provider parity; retention/revocation and owner-assisted receipt recovery; handling external refunds/disputes and unknown provider creation; production-grade abuse controls, alerting and escalation ownership. No actual customer order or live transaction is authorized.
