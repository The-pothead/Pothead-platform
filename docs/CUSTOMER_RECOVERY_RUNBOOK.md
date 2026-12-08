# PH-051 customer recovery — supervised preview runbook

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
