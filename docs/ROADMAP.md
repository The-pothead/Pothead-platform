# The Pothead — Master Development Roadmap
**Baseline:** 2026-12-05 | **Roadmap revision:** 1.5 working | **Current release:** v0.2 cloud alpha (in development; not released) | **Owner decisions:** D01–D07 in [OWNER_DECISIONS.md](OWNER_DECISIONS.md)

## Product charter (locked for launch)
The Pothead is a preorder-only, limited-release baked potato business in East Texas. Design for one owner, 2–3 drops and 80–120 potatoes per week after a 25-potato pilot. Growth is optional. No truck, delivery marketplace, franchises, payroll or always-open restaurant POS is required for launch.

Permanent menu: The Po-Taco, The Classic, The Pot of Gold, The Pothead, The Hangover, The Hotbox. Prices and recipes pending owner approval; no open custom builds. Optional Munchies and extra categories require owner approval. Default guest checkout; maximum four potatoes and one drop per checkout. Owner controls sales windows. Initial regular drops are 40 potatoes; 20-minute pickup interval is the preferred default; slot limits remain undecided. Single owner account, comprehensive ingredient/recipe/packaging and order inventory tracking. Keep costs minimal; no new paid subscriptions without approval. Brand: Get Baked. Get Loaded.

## Ground rules
- One source of truth: this roadmap in the private GitHub repository, with an issue per work item and evidence per gate. No release is complete merely because the code exists.
- Implement in release order. Fix critical reliability/security issues before new features. Each PR references its item IDs, includes tests and has a preview where applicable.
- Keep customer PII out of public endpoints, logs and test fixtures. Separate preview/test data and production data. Never commit secrets. Use Supabase Auth for owner/staff; server-side authorization on every owner operation. No public owner signup. No default demo password online.
- All money is integer cents; all timestamps are timezone-aware (UTC storage, America/Chicago display). Server controls pricing, capacity, tax and order state. Snapshot recipes/prices on confirmed orders. Financial reporting separates tax, fees, refunds, cost and operating expense.
- Payments and inventory must reconcile under retries, concurrent orders and failures. No live payment until the launch gate. Use approved pickup location and food permits before accepting real sales.
- Changes to the launch scope require owner approval; backlog is not a release commitment. Each item remains open until implementation + tests + evidence are recorded.

## Release ledger
Status: DONE = verified for the stated environment; PARTIAL = code exists but gate not satisfied; BLOCKED = prerequisite missing; OPEN = not implemented/verified. Baseline re-run of local API test passed on 2026-12-05; full browser test remains unverified.

| ID | Release | Work package | Status | Acceptance evidence |
|---|---|---|---|---|
| PH-001 | 0.1 | Local core storefront and owner API | DONE (local API) | `python test_app.py` passes; order, slot concurrency, idempotency, auth and cancellation tested |
| PH-002 | 0.1 | Local browser smoke test | PARTIAL | Mobile + desktop screenshots and full browser order flow |
| PH-010 | 0.2 | Dedicated infrastructure | DONE (preview infrastructure) | Isolated Free Pothead-preview; branch-scoped Vercel config; hosted connectivity and actual owner order persistence verified. Usage allowances still monitored. Production untouched. |
| PH-011 | 0.2 | Next.js/TypeScript port and repeatable builds | PARTIAL | Locked npm ci, lint/types/build, unit and HTTP tests passed; owner mobile flow passed; original local alpha parity and desktop workflow remain open. |
| PH-012 | 0.2 | Postgres schema and migration/seed | DONE (preview schema) | 001–004 installed, 14/14 private tables RLS; missing FK indexes resolved; disposable apply/restore/reapply and hosted fixture/order queries verified. |
| PH-013 | 0.2 | Supabase Auth + owner authorization | PARTIAL | Owner real sign-in and sign-out passed, zero remaining owner sessions; simulated negative tests passed. Hosted nonowner/expired-token and production hardening remain open. |
| PH-014 | 0.2 | Transactional demo checkout and capacity | PARTIAL | Engine concurrency and retry tests passed; real owner-gated checkout, collection and cancellation verified. Anonymous guest endpoint and full stock ledger remain outstanding. |
| PH-015 | 0.2 | Cloud preview regression | PARTIAL | Owner mobile 13/13 passed; guest user reported good; hosted pass-backed order persisted; cross-deployment persistence verified. Drop create/publish/close candidate; remaining negative/desktop/parity checks. |
| PH-020 | 0.3 | Menu/recipe editor and Munchies | PARTIAL | Hosted initial recipe editor and draft menu refresh verified; CI 47588729527 passed. Munchies and complete browser acceptance pending. |
| PH-021 | 0.3 | Drop editor, templates and duplicate | PARTIAL | Initial hosted draft creation, publish and close verified; owner reported good, 3 drops persisted. Independent location creation and draft editing pending. |
| PH-022 | 0.3 | Ingredient ledger and purchasing | PARTIAL | 008–009 installed in preview, CI 47589240953 and hosted rollback lifecycle passed; fictional opening stock and enforcement enabled in isolated preview; PH-026 cross-drop CI passed. Yield/cost valuation and full acceptance remain open. |
| PH-023 | 0.3 | Prep lists, kitchen and pickup counts | PARTIAL | 010 installed, CI 47589691748 passed, hosted production reconciliation passed. Labels, no-show policy and browser/print acceptance pending. |
| PH-024 | 0.3 | Financial management | PARTIAL | 011 installed, hosted reconciliation and CI 47590068479 passed; cost valuation, payment reconciliation, full export and browser acceptance remain. |
| PH-030 | 0.4 | Stripe test checkout | PARTIAL | Real protected storefront $11 sandbox payment verified Dec 6; no public guest capability or live payment. |
| PH-031 | 0.4 | Reservation expiry + payment reconciliation | PARTIAL | 012–014 hosted; verified paid observation converted exactly once; signed webhook/scheduler and abandoned creation recovery not accepted. |
| PH-032 | 0.4 | Cancellation and refund controls | PARTIAL | 015–019 hosted, refund worker/approval enabled in sandbox; actual refund and external reconciliation pending. |
| PH-033 | 0.4 | Payment failure/concurrency regression | PARTIAL | First $11 sandbox purchase converted to one kitchen order and replay checked. CI 47704966289 passed. 020 protected return receipt installed and CI passed; 021 refund-aware receipt hosted; 022 capability-scoped paid guest hosted, CI passed; 023 signed edge ingress/recovery hosted and activated in sandbox; five outstanding unpaid holds, webhook/scheduler, guest and refund acceptance remain. |
| PH-040 | 0.5 | Customer email + pickup communication | OPEN | Receipt, reminders, ready notice, cancellation/refund; outbox/retry/dedup; real sender verified |
| PH-041 | 0.5 | SMS, consent and waitlist | OPEN | Separate marketing opt-in; unsubscribe; consent evidence; failed text does not break orders; sold-out waitlist |
| PH-042 | 0.5 | Pickup lookup and optional QR | OPEN | Opaque order token; owner-only lookup; no PII in QR; duplicate scan safe |
| PH-050 | 0.6 | Brand and storefront polish | OPEN | Mobile-first product photography, accessible UI, drop links, loading/sold-out states, responsive checkout |
| PH-051 | 0.6 | Marketing and basic analytics | OPEN | Shareable links, opt-in launch announcements, funnel metrics without exposing PII |
| PH-060 | 0.9 | Security, reliability and recovery | OPEN | RLS/advisors, rate limits, secret scanning, backup/restore drill, monitored errors, rollback runbook |
| PH-061 | 0.9 | Operational rehearsal | OPEN | Three simulated 40-potato drops; 120/week; no oversells, payment mismatches, missing orders; owner can run workflow on phone |
| PH-062 | 0.9 | Food business readiness | OPEN | Approved commercial kitchen/pickup and permit, food safety procedures, allergen disclosures, tax setup, privacy/refund terms, insurance review |
| PH-070 | 1.0 | Production release and controlled pilot | OPEN | Owner signoff; production isolated; domain + HTTPS; live payment configuration verified; staged 25-potato pilot reconciled before expansion |

## Release gates
- **0.2 cloud alpha:** preview only; no real customer data or money. All PH-010–015 pass. Replace the SQLite runtime; preserve existing workflow and tests. The local alpha remains an archive, not the production codebase.
- **0.3 operations beta:** owner can manage a full week of drops, recipes, shopping, kitchen and costs without spreadsheets. PH-020–024 pass.
- **0.4 commerce beta:** Stripe test mode only; PH-030–033 pass with recorded webhook/concurrency evidence. Separate payment and fulfillment states; no confirmed order without verified payment.
- **0.5 automation beta:** reliable transactional messaging and pickup; PH-040–042 pass. Marketing only with opt-in.
- **0.6 design beta:** professional branding and mobile-first conversion; PH-050–051 pass.
- **0.9 release candidate:** all prior gates and PH-060–062; manual owner acceptance; no open critical/high security or payment/inventory defects.
- **1.0 pilot:** PH-070; first small prepaid drop; reconcile sales, tax, payments, refunds, inventory and all pickups. Expand to 2–3 drops/80–120 weekly only when owner chooses.

## Architecture and data boundaries
Next.js on Vercel, private GitHub repo, Supabase Postgres + Auth + Storage, Stripe Checkout, transactional email and optional SMS. Browser gets only public menu/drop availability; no direct table access to orders or costs. Server checks identity and owner authorization, validates inputs, and invokes narrow transactional operations. Postgres enforces constraints, unique keys and locks; Stripe owns payment truth, database records reconciliation. Production secrets in protected environment settings. No Vault & Ledger data or project reuse.

Core entities: staff profiles, locations, menu items, recipe versions, ingredients, inventory ledger, drops, drop items, pickup slots, reservations/orders, immutable line snapshots, payment events/refunds, notifications, audit events and expenses. Model only what the current release requires; keep later tables as design until their release.

## Verification matrix (minimum)
- Guest selects any of six, optional Munchies, valid slot, submits, sees receipt. Invalid quantities, invalid slot, closed drop, stale prices and client tampering rejected.
- Simultaneous requests for final item/slot/drop capacity: only available quantity succeeds; cancellation releases capacity once. Multi-potato order counts by potatoes, not number of transactions.
- Payment session failure releases hold; webhook replay does not duplicate order or notification; late successful payment after expiry enters safe reconciliation path, never silently oversells.
- Owner can create/publish/close/duplicate a drop, adjust valid inventory, view prep totals, fulfill and refund. Anonymous and other authenticated users cannot read orders or mutate owner resources.
- Timezone/daylight-saving boundaries, cutoff and pickup window, mobile Safari and desktop browsers, expired sessions and retry after network loss.
- Production readiness: migration rehearsal, backup restore, monitoring, documented rollback, zero sensitive data in logs, legal/operational signoff.

## Change control and release log
Each PR: item IDs, scope, migrations, test commands/results, screenshots/preview URL, risks, rollback notes. Update statuses only after proof. Keep an unresolved defect list with severity and owner. Release tags `v0.2.0`, etc.; patch releases for fixes. Never promote preview code automatically to live sales.

| Date | Evidence / decision | Next action |
|---|---|---|
| 2026-12-05 | v0.1 source inspected; local API integration test re-run passed. Existing Supabase organization and Vercel team are associated with Vault & Ledger; no Pothead project identified. | Confirm account placement for isolated Pothead resources; provision and record costs/IDs; start PH-011–015. |
| 2026-12-05 | Owner selected independent Pothead organizations. Rechecked connected Supabase and Vercel accounts: only Vault & Ledger organization/team visible. Available connectors cannot create organizations/teams or a GitHub repository. No cloud changes or charges made. | Owner creates separate accounts/organizations and private repository and grants connector access; verify targets, obtain any required cost approval, create dedicated projects, and record evidence before closing PH-010. |

## Deferred after 1.0
Loyalty, gift cards, customer accounts, referrals, public Munchies voting, catering, delivery, multi-location/staff expansion and native app. Revisit only when the owner identifies an operational need or proven demand.

## Updated cloud evidence (2026-12-05)
- Dedicated resources: private The-pothead/Pothead-platform repository; Vercel project the-pothead on the shared V and L team; Supabase Pothead-dec. No V&L application/database reuse.
- PH-010: direct SQL SELECT 1, production coming-soon page and Supabase Auth health returned success; test data isolation remains open. No new paid services provisioned.
- PH-011: draft PR #1, alpha.2 commit cce67122b48da52c4f6e27eff93088b9476c17e7; Vercel preview READY; CI run 47577714179 passed. No production merge or database writes. See [PH-011](PH-011.md) and [owner decisions](OWNER_DECISIONS.md).
- Historical entries above document earlier blockers and are not the current connection status.

## Owner acceptance evidence (2026-12-05)
- Owner submitted 13/13 PASS results for real sign-in, catalog load, pilot selection, three potatoes, pickup selection, order submission, reload/persistence, preparation, ready, collection, second order/cancellation, capacity restoration and sign-out/access denial.
- Hosted SQL independently confirmed 3 collected orders totaling 9 potatoes, 1 cancelled order totaling 4 potatoes, pilot remaining 16/25, regular remaining 40/40, six used planned requirement records and two released, complete lifecycle events, zero owner sessions. No payment or actual stock movement.
- CI 47586557401 both jobs succeeded. Real owner mobile workflow accepted; full v0.2 release gate remains open. Finish guest path, drop editor, cross-deploy persistence and remaining regression/security tests before declaring release or merging to production.

## Operations workspace refinement (PH-025 working)
Eight dedicated responsive owner sections, automatic initial catalog/queue load, bounded overview metrics with explicit scope, order search/filter, persistent form state across section navigation, separate settings/guest testing, refresh and session controls, exact order retry snapshot. No database migration or production change. Browser acceptance including mobile navigation/print, session expiry and unknown-outcome retry remains required. All 0.2/0.3 release gates remain open until evidence supports closure.

## PH-026 stabilization candidate
Cross-drop stock concurrency and end-to-end stock/kitchen/finance reconciliation added to disposable CI. No hosted test stock or production writes. Release acceptance remains separate from automated coverage.

## December 6 commerce acceptance evidence
- First paid sandbox checkout $11, one Classic, manual trusted Stripe retrieval + atomic database reconciliation; one confirmed stripe_test order, two stock reserve events (150g ingredient, one container), one status event, replay returned same order. Hosted kitchen and payment reports verified. No real money. Five earlier unpaid holds outstanding (two attached unpaid, three uncertain creating); do not release without evidence. Current release gates 0.2–0.4 remain open. Next PH-033E1 protected storefront receipt and targeted return confirmation, then actual refund tests, guest capability, automated delivery and recovery, remaining release acceptance. Owner decided checkout only on storefront, owner dashboard monitoring/refunds.

## Owner UI/UX feedback — Dec 6
Owner could not easily locate sandbox acceptance drop in Payments. v0.6 backlog: automatic payment loading, direct refund action from order, active/history filters, fewer dropdowns and refreshes, consolidate recovery controls and keep technical sandbox controls separate. Actual refund acceptance remains open.

## Commerce verification — Dec 6
Two paid $11 test orders reconciled ($22 gross); two verified expired unpaid holds released; three unknown creations retained. No live transactions. Guest checkout available through one-use test passes in protected preview, browser acceptance still open. Dedicated Supabase Edge webhook/recovery deployed and activated; fresh credential preflight and two manual recovery runs passed; five-minute cron active, real signed delivery and actual refunds still pending. Vercel authentication unchanged. Actual refund and external reconciliation still open.

## PH-033F2 verification
First scheduled worker invocation succeeded at 20:00 Chicago, HTTP 200 idle (Dec 6). Three legacy unknown creations remain review. Bounded Stripe discovery candidate 024 provides audit and positive-match recovery without negative-evidence stock release; pending CI/deployment. Actual Stripe delivery/refund acceptance still required.


### Dec 6 sandbox acceptance evidence
Migration 024 installed after corrected CI 47733730597 passed both suites. Edge v6 active; all three legacy unknown creations scanned with complete no-match review results; inventory retained. Actual Stripe event evt_1UjrWB6fw1yRX0kQx6331WMu matched the new $10 Po-Taco test checkout, independently read Stripe complete/paid/livemode=false; durable webhook job done/confirm_once, linked order aaf620fb-de24-48f5-8c05-faceeda9a81b confirmed, exactly one linked hold and two stock reserve events. Stripe pending_webhooks=0. Three paid sandbox orders totaling $32. Owner reports checkout flows better. Actual signed webhook acceptance passed; partial/full refund acceptance, guest browser acceptance, legacy review disposition and final commerce gate remain open. No production changes.


### Actual full cancellation refund acceptance
Owner approved remaining $8 on Classic order 34d06ef9-eb81-4f34-854c-082e40a74400; request 6f8bd13a-c780-440b-8d99-e183f9697e0e. Worker manually dispatched via existing scheduler path 22; job done/succeeded. Independently verified Stripe refund re_3UjnmA6fw1yRX0kQ0t9PrwjZ succeeded, 800 USD cents, exact request metadata. Receipt cancelled, $11 gross/$11 refunded/$0 net/$0 pending. Two stock release events; reserved ingredient balance 875g to 725g and packaging 6 to 5, on-hand unchanged. Partial and full cancellation acceptance passed. Gross sandbox payments $32, verified refunds $11, net $21. Remaining gates: guest browser acceptance, final reliability/concurrency, legacy uncertain reservation disposition, external refunds/disputes reconciliation. Owner reported first approval attempt not received and retried successfully; status clarity/polling backlog. No production changes.


### PH-033F4 acceptance evidence
Owner confirmed guest checkout browser test. Independent Stripe retrieval confirmed $15 Hotbox sandbox payment, hold 7476bbc2-ed57-490e-8f8a-febb26de58db linked to a guest pass and exactly one confirmed order 3e07d0a9-3ddf-4e1b-85a1-1b68fa14c648. Signed webhook evt_1UjrtL6fw1yRX0kQJHuJQabA done/confirm_once; receipt $15 net, zero pending refunds, two inventory reservation events. CI 47737120946 both jobs passed; schema logs explicitly confirm cross-drop paid stock contention, concurrent payment observation exact-once conversion, concurrent refund approvals and duplicate release prevention. Four paid sandbox transactions totaling $47 gross, $11 verified refunds, $36 net. Guest acceptance and concurrent commerce regression passed. Three legacy unknown creation review jobs still retain inventory, external refunds/disputes reconciliation and PH-034 final gate remain open. No real funds or production changes.


### PH-034A — external commerce baseline and audit candidate
Fresh read-only reconciliation on December 6 Chicago: the pinned Stripe sandbox returned a complete list of six Checkout Sessions (four paid $47, two expired unpaid $22); both successful refunds ($3 and $8) exactly matched local request IDs, payment intent and amount; complete refunds list contains no external refund, complete disputes list empty. Preview has four converted, two released and three held/creating reservations; three held potatoes/$33 uncollected, no attached session or intent. All three prior bounded discovery audits completed with zero matches and review outcomes; full sandbox list independently corroborates absence. Preserve inventory and review state: a missing record alone does not authorize release. Active Edge v6, migration 024; no hosted writes or live actions. Added bounded sandbox-account-verified per-payment-intent GET audit for known attached refund IDs and disputes; strict identity, currency, status, pagination and amount checks; unknown, missing or mismatched refund and any dispute trigger review. Never auto-cancels, releases stock, submits money or writes a ledger. Tests included in standard npm test; CI evidence pending. Not wired to the scheduler, durable review queue, owner read model or refund approval gate. Pending/unattached local refund requests require separate handling before integration. Next PH-034B: durable observations/review queue, owner visibility and payment/refund race controls, actual sandbox external-event acceptance, and an auditable decision for legacy holds; keep PH-034 open.


### PH-034B — persistent external review candidate
PH-034A CI 47741494350 passed; matching Vercel preview READY. Candidate 025 adds a default-disabled external audit queue, fenced 90-second claims and append-only sanitized audit observations. Claim only converted holds with no unsettled local refunds; finish under the order lock rechecks the immutable local quote and discards stale scans. Detected external refund/dispute review remains latched even if a later scan matches; new approvals are blocked, existing refund recovery untouched. Owner-scoped review RPC provides paginated findings; no customer payloads, raw Stripe objects, or lease data exposed to owner. No automatic order/inventory/financial ledger changes. Rollback-only disposable CI covers denied grants, disabled gate, duplicate claim, stale lease, invalid totals, durable observations, owner review report, approval guard and sticky review. Migration not hosted, audit scheduler and dashboard not wired, no actual external-event test yet. Need pre-submit authoritative reconciliation (including in-flight requests), explicit owner review disposition and legacy hold decision before PH-034 closes; periodic scan alone cannot prevent an external Stripe action racing an internal refund. No production changes.


### PH-034C — hosted queue and integration candidate
PH-034B CI 47742031719 completed successfully; Vercel READY. Applied exact tested 025 to Pothead-preview only. Verified audit gate false, zero audit jobs/observations, four converted holds/$47 gross/$11 successful refunds, no anon/auth worker execute and service-role execute granted. 026 candidate adds separately authenticated audit scheduler action and integrates external review reporting/refund-disabled flags into existing owner payment report. Edge candidate processes at most one audit per tick including idle commerce ticks; uses read-only Stripe retrieval and fenced finish. Owner Payments displays flagged orders, observed external amounts and states, and does not present absent findings as proof of no Stripe activity. Added scheduler and integrated SQL regressions. 026 not applied, Edge v6 unchanged, new gate remains disabled pending CI, hosted integration and real audit acceptance. Pre-submit guard and external event acceptance/legacy hold disposition remain open. Production untouched.


### PH-034C — hosted sandbox integration acceptance
CI 47742683073 passed, Vercel READY at 23b9a314. Applied exact migration 026 to Pothead-preview; deployed Edge v7 from that tested commit, adapting only the entrypoint's relative import for the flat deployment bundle. Existing scheduler, webhook and refund gates preserved. Authenticated probe 34 returned HTTP 200, verified pinned Stripe sandbox account, database and signing-secret configuration. Guarded activation enabled external_audit_enabled; existing five-minute cron active. Four sequential authenticated manual dispatches 35–38 returned HTTP 200, each processed one matched audit. Four durable observations, four checked orders, zero review flags, zero outstanding leases. Gross $47, Stripe/local successful refunds $11, net $36; four converted holds and three legacy held/creating reservations remain unchanged. No new Stripe payment/refund, inventory changes or production changes. Hosted baseline accepted; new automated cron audit invocation, actual external refund/dispute review acceptance and owner browser review panel acceptance still need evidence. Next PH-034D pre-submit external reconciliation including in-flight refund ambiguity, then explicit review resolution and legacy disposition; PH-034 remains open.


### PH-034D — guarded refund preflight candidate
Existing Edge v7 and cron verified: after manual dispatches 35–38, four subsequent scheduled audit invocations returned HTTP 200 idle; no outstanding due scans. Candidate 027 introduces a service-only guarded claim, immutable prior-refund snapshot, lease-bound recheck immediately before new submission, and durable review outcome for a conflict without mutating money, order, or stock. New worker checks the pinned Stripe account and complete bounded refund/dispute lists before POST; one exact lost-response refund is retrieved and validated, not submitted again. Conflicting matches, unknown or missing prior refunds, disputes and insufficient remaining balance fail closed; known attached refunds continue authoritative retrieval. Old claim RPC can be disabled using refund_preflight_required (default false). New code uses claim_guarded and must fail closed before 027 is installed. Rollout: pass exact-head CI, confirm no unsettled requests/running leases, pause refund processing during migration and Edge update, activate required guard to deny old worker deployments, verify and restore existing sandbox refund controls. Regression tests cover candidate scan, recovery, refusal, expired/changed lease/context, disabled legacy claim and review persistence. No hosted migration or refund transaction yet. A direct Stripe mutation racing the GET/POST cannot be eliminated by local leases; restrict external refunds operationally, keep Stripe idempotency/amount enforcement, review ambiguous outcomes. Actual external-event acceptance and legacy hold disposition remain open; no production changes.


### PH-034D–F — hosted activation and final acceptance handoff
PH-034D: CI 47745467014 caught malformed SQL dollar quoting; corrected c487bfe passed both suites in CI 47746155078. Paused refund approvals/worker with zero unsettled jobs; applied 027 to preview, deployed Edge v8, authenticated probe 45 HTTP 200 verified Stripe sandbox and database, enabled mandatory preflight and restored existing refund controls. Service-role legacy claim rejected; guarded claim idle, dispatch 46 HTTP 200. PH-034E: fresh complete Stripe lists contain six sessions, four successful PaymentIntents, two matched successful refunds and zero disputes; three old holds have no matching Session/PI. Explicit retain-for-review disposition, not force-release. Migration 028 and owner UI passed CI 47746547829, Vercel READY, applied only to preview; verified three holds/scans unchanged and owner report updated with anon denied. PH-034F acceptance ledger and rehearsal steps in docs/PH-034.md. Hosted invariants: four paid/$47, two refunds/$11, net $36, zero converted mismatches, duplicate conversions, over-refunded orders, unsettled refunds or external review flags; three held/$33 not revenue, two verified unpaid expirations/$22 released. Production independently read: zero migrations/zero private app tables. PH-034F is reached but OPEN pending owner browser acceptance, a fresh guarded sandbox refund, explicit authorization for dedicated external-refund/dispute simulation, and retained-exception signoff. No new payments/refunds, production changes or paid services. Do not mark formal release gate closed.


### PH-034F — engineering acceptance and owner handoff
Fresh signed guest checkout $10 and guarded $1 partial refund on prior order passed; replay idle, no duplicate refund/stock release. Explicitly authorized separate direct Stripe $1 refund detected by hosted worker (dispatch 52, HTTP 200 review), durable flag and rollback-only refund insertion rejection verified. Local net $45 vs Stripe $44 explained by one external review; three legacy holds/$33 retained. Hosted owner report test verified blocked order, external amount and three legacy exceptions. UI clarification 9b0ba2c labels local ledger net, observed review difference and unavailable refunds. See docs/PH-034.md for evidence and disposition. Engineering checks passed for checkout, guarded refund and external refund detection; formal PH-034F owner browser and retained-exception signoff remain open; hosted dispute not exercised. No further sandbox financial mutation or production changes.


### PH-040A — transactional notification foundation
PH-034F prior handoff CI 47748560180 passed; outstanding owner signoff and sandbox exceptions remain pre-launch gates. Started PH-040 (automation beta) with private default-disabled event-intent capture (migration 029), unique semantic identity per paid confirmation, ready/cancellation and verified successful refund. No recipient PII, sender, historical backfill or network delivery. Added lifecycle regression tests and database CI. See docs/PH-040.md for PH-040A–F release sequence and proposed contact/sender decisions. Candidate only until exact schema CI and preview installation verified; no real emails, paid services or production changes.


### PH-040A–D — hosted notification rehearsal foundation
CI 47749865983 passed corrected 029/030, CI 47750182272 passed 031 and renderer suppression; exact migrations applied to isolated preview, Vercel READY at 73ce50c. Five transactional templates, deduplicated private event intents, bounded leased rehearsal queue, retry/stale-quote protection, reminder rehearsal with configurable proposed 60-minute lead. All three capture/rehearsal/reminder flags false; zero intents/jobs, no contacts or emails, service-only RPCs and private RLS verified. Actual sender, contact capture and delivery outbox/worker remain unimplemented pending owner contact-policy and free provider selection. Recommend Resend Free candidate subject to owner approval and daily quota limits; no paid overage or domain purchase. See docs/PH-040.md. No production changes. PH-034 final owner signoff remains pre-launch requirement.


### PH-040B — approved customer contact and curbside pickup
Owner created Resend account and approved first name/email/phone and vehicle make/model/color required; last name optional, guest checkout, optional marketing consent, reminder 60 minutes before pickup. Candidate 032 atomic validated guest contact reservation and private table; older guest reserve path denied, existing pass recovery retained. Candidate 033 owner active pickup contact report; UI shows name, phone and vehicle, not email or consent; no display after collection/cancellation. Storefront form and validation added; tests cover contact and vehicle requirements, exact retry, no contact disclosure and owner pickup scope. CI and preview deployment pending; Resend sender/adapter and delivery gates still unconfigured. No mail, SMS, paid services or production changes.


### PH-040B–E — hosted contact capture and simulator email integration
CI 47836119148 passed, migrations 032/033 installed. CI 47837392253 passed, Vercel READY, migrations 034/035 installed, Edge v9 active. Simulator-only Resend transport, durable frozen outbox, lease and retry safeguards, 20-hour cutoff, rolling test quota, independent scheduler gates; authenticated probe 171 and tick 172 HTTP 200. All four notification gates disabled; no messages sent or backfilled, no real customer email delivery. Owner needs to add POTHEAD_RESEND_TEST_API_KEY to Pothead-preview Edge secrets. Browser contact/pickup acceptance, simulator send and delivery evidence, signed provider events, notification owner report and production sender readiness remain open. See docs/PH-040.md. No production changes or additional cost commitments.


### PH-040E — actual simulator acceptance
Preview key validated; controlled notification gates enabled. Browser $10 order outside simulator allowlist rendered only, no send. Separate $12 browser order with delivered@resend.dev confirmed once, actual Resend acceptance in tick 184, one attempt and provider ID recorded. Repeat tick 185 idle; exactly one accepted outbox, no duplicates or stock release. See docs/PH-040.md. Provider delivered-event verification, signed provider webhook, owner notification visibility and remaining lifecycle acceptance open. No real customer emails or production changes.


### PH-040F1 — delivery evidence and owner monitoring
CI 47844901341 passed, Vercel READY, migration 036 applied, dedicated signed Resend endpoint deployed to preview. Private append-only event evidence, duplicate protection, delayed/failed/contradictory delivery status and owner notification panel under Payments. Hosted owner report confirms accepted test message; RLS/grants verified. Capture gate remains off; no delivered evidence yet. Await owner Resend webhook registration and signing secret POTHEAD_RESEND_TEST_WEBHOOK_SECRET. Remaining hosted lifecycle acceptance and production sender readiness open. No production changes.


### PH-040F1 — hosted webhook acceptance passed
Owner configured webhook, preview capture gate enabled, unsigned probe 193 rejected. Existing $12 simulator order moved to ready by owner; pickup_ready accepted once and signed sent/delivered events correlated to exact provider ID. Replay 195 idle, no duplicate send or inventory release; authorized owner report projects delivered without PII/payload. Initial confirmation still accepted only (predates webhook). Remaining hosted reminder, failure and refund/cancellation tests plus closeout. See PH-040.md. Production untouched.


### PH-040F2 — bounce simulator and hosted reminder boundary
CI 47851816325 passed at d058e92616eefe76e037c5983e03c331087765ef; Vercel READY, migration 037 installed in preview; commerce Edge v15, Resend Edge v3 ACTIVE. Exact two-address simulator allowlist, bounce address restricted to order-confirmation only, payload recipient bound to trusted contact in quote and authorization; signed bounce webhook tested, no follow-up sends to bounce address, no arbitrary recipient. CI verified failure projection and contradictory terminal review. Hosted rollback-only reminder boundary against actual $10 confirmed order b930b906-0997-4498-bcfd-46204e191ce0: zero at 61 min, exactly one at 60 min, no duplicate at 59 min, ready order excluded, all inserted intents rolled back; zero persisted reminder intents. No published pickup slot within one hour currently; actual reminder sending pending separate appropriately timed test checkout. Tick 197 HTTP 200 idle, two accepted outbox rows and two signed provider events unchanged. No new payment/refund/order mutation or production change. Next owner test: new guest sandbox checkout with bounced@resend.dev, leave order confirmed; verify actual signed failure and no duplicate. Then dedicated near-term delivered simulator checkout for reminder + explicit refund/cancellation test.


### PH-040F2 — hosted bounce acceptance passed
Owner placed a separate $10 sandbox order f36ad7cb-a365-408d-b924-ea663d53e711 (hold be981b4d-85d4-42a1-befc-4d248f444ba5) using bounced@resend.dev. Confirmed once, two stock reserves and zero releases. Confirmation intent 1b43ba16-c050-4fa8-bade-84a42274f6df accepted in tick 199 HTTP 200 on attempt 1, provider ID 01a25118-c9ef-7781-bb46-8ee9df552a01; signed email.sent 2026-12-07T15:21:49.038Z and email.bounced 2026-12-07T15:21:49.401Z. Authorized owner report verified failed projection without email/payload disclosure. Replay tick 200 HTTP 200 idle, attempts unchanged at one, exactly two correlated events, three total outbox rows, order remains confirmed. No extra sends, refunds, cancellations or production changes. Hosted reminder delivery and refund/cancellation notifications remain open; require separate eligible delivered-simulator order and explicit sandbox refund/cancellation authorization. No real recipient emails.
