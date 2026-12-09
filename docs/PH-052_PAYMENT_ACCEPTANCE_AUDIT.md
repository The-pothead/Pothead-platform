# PH-052 payment acceptance and release audit
Date: December 8, 2026 (Central). Scope: Pothead-preview only; PR #7. Not production approval.

## Hosted acceptance evidence
- First payment $19.97: verified paid, one payment outcome and consumed allocation; owner advanced confirmed -> preparing -> ready -> collected.
- Second $9.99: automatic reconciliation at 19:13:01 CT after webhook at 19:12:02. Customer tracking verified by operator after refresh.
- Interrupted $15.99: operator closed checkout after payment; webhook at 19:22:28, scheduled confirmation at 19:23:01. Consumed allocation, kitchen ticket, confirm_once.
- Receipt recovery: operator verified original receipt using saved capability in another browser. Do not record recovery codes.
- Approved cancellation/refund of second order: one refund, 999 cents, succeeded on first submission; provider retrieval matches stored payment intent and metadata. Original allocation retained by design, fulfillment fenced by refund trigger. Temporary target-only constraint removed after DB gate disabled. Edge probe verified refund disabled; Vercel preview-only flag restored false and new deployment READY. Scheduler reactivated after successful probe and guarded tick.
- Gross sandbox payments 4595 cents; verified refunds 999 cents; net 3596 cents before fees/costs.
- Abandoned $13.99: unpaid, held, no paid record; natural Stripe expiry 19:52:29 CT. Pending observed release; do not manually expire or release this test.
- Production alias remained on dpl_AQ3gjpha1ja4nM2iNWRPTZGkAY83; no main merge or production changes.

## Security and reliability checks
- All 17 relevant private customer/scheduler tables have RLS; no direct SELECT/INSERT/UPDATE/DELETE grant for anon, authenticated, service_role.
- Anonymous execution denied for audited customer RPCs; service worker RPCs restricted to service_role, owner RPCs authenticated with active non-anonymous owner session guard. Definer routines use explicit empty search path.
- Customer session capability 32 random bytes, digest stored, secure HttpOnly same-site cookie with bounded expiry; exact origin and strict input validation. Provider facts retrieved server side; signed webhook ingress and event dedupe; no browser-provided totals/provider evidence. These are source/catalog checks, not a comprehensive external penetration test.
- Scheduler 22 successful SQL runs at initial audit, latest health tick_ok, HTTP 200; 10 completed payment jobs, no queued/running/review at later sample. Cron success by itself is not proof of worker success.
- CI for 1d3ed771b23e0cc579ecb8a5170dba9d2dcaf2f1: Verify cloud alpha 48202118559 and PH-050 isolated browser acceptance 48202118510 succeeded.

## Open release gates
| ID | Priority | Finding and closure criteria |
|---|---|---|
| PAY-01 | High | Legacy pg_net queue/response tables readable by anon/authenticated/service_role; request queue stores headers. New customer scheduler deliberately uses isolated synchronous HTTP instead. No actual disclosure established. Audit legacy grants/dependencies, restrict access and rotate potentially exposed legacy scheduler credential in preview first, verify legacy job; separate approval before changing legacy or production configuration. |
| PAY-02 | High | Edge processes one payment job per minute (theoretical 60 jobs/hour, not 60 orders/hour); open sessions also generate polls in five-minute buckets and claim sorts by due time without webhook priority. Approximately five continuously open checkouts can consume nominal capacity on polling alone. Implement bounded throughput/backpressure, webhook priority with anti-starvation, queue-age limits and burst/failure testing; preserve leases/idempotency/timeouts. |
| PAY-03 | High | Health row exists but no external alerts. Scheduler may enter 8-minute cooldown on uncertain transport/5xx; persistent reviews/failed jobs need independent alerting and operator recovery escalation. Add queue age, stale heartbeat, review and repeated failure alerts with delivery/recovery test. |
| PAY-04 | High | Global session issuance cap 30/min and per-session holds exist, but no verified per-client abuse controls before public release. Add trusted rate limiting and reservation abuse protection, test legitimate bursts and adversarial holds. |
| PAY-05 | Medium | Return-page polling ends after 12 checks at five-second intervals; scheduling plus webhook delay may exceed this and operator observed manual refresh. Extend bounded polling, refresh on visibility/focus and clear delayed status messaging; test delayed confirmation. |
| PAY-06 | High | Natural expiration acceptance pending; confirm released allocation, no paid record or refund, exact-once release. |
| PAY-07 | High | Production-specific configuration, live provider/account and legal tax policy are not approved or verified. Do not enable live processing from this sandbox setup. |
| PAY-08 | Medium | Scheduler installation is environment-specific; runbook documents operations but no reviewed reproducible installation/rollback script or independent outage drill yet. |

## Disposition
Supervised sandbox payment and refund paths accepted; final audit open. No production release. Findings are not fixed by this documentation commit. No secrets or customer contact data recorded.
