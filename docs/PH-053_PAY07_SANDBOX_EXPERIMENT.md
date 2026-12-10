# PH-053M.6 — supervised unpaid sandbox tax parity experiment
Status: design only; no provider execution authorized. PAY-07 remains open.

## Scope and stop rules
- Dedicated verified Stripe sandbox account, non-customer fixture, synthetic names only, no customer data, no webhook or customer reservation, no inventory/receipt/notification action. No live key, no payments, no refunds, no existing object modification.
- Before any requests, owner must approve exact sandbox account, request budget, fixture cases, test-only scoped credential, operator, secure independent evidence storage and cleanup/expiry disposition. No keys in chat or repository.
- Do not assume actual Texas tax rate or taxability; use expressly fictional basis points. Do not publish configured tax through existing Menu V2 gates.
- Preparation is offline: calculate expected line and order totals independently, validate mixed taxable/untaxed coverage, exclude zero charge lines from provider request, and fail closed on unresolved order-level rounding. A ready plan is NOT permission or proof of provider support.

## Proposed first evidence sequence (not executed)
1. Choose one actual menu fixture with all six charge kinds represented and a fictional mixed-tax policy. Record original immutable quote and independent calculator result. Choose a separate rounding-boundary case only after the first succeeds.
2. Verify the dedicated sandbox account and supported pinned API version using approved read-only evidence. Verify test-only exclusive manual rate and price behavior; do not assume a configured rate applies until authoritative provider evidence is obtained. Separate approval for any create operation.
3. If approved, create distinct synthetic test prices per positive charge and one exclusive fictional tax rate; retain verified price and rate provenance against the original quote before opening a single unpaid session. Quantity one per aggregate charge, no discounts, shipping, automatic tax or adaptive pricing. No customer checkout URLs exposed.
4. Retain independently the session-bound manifest digest and original creation evidence. Retrieve the exact unpaid session and complete line list; validate rate identity and provider evidence provenance before the current amount parser. Never match by description. Record provider request IDs, pinned API version, sanitized observed lines and independent result; no credentials or checkout URL in evidence.
5. Compare each line and aggregate with the frozen independent expectation. Any difference, unknown response, incomplete list, wrong environment, ambiguous creation or unauthorized event stops the experiment without automatic retry. Reconcile separately; session expiration/cleanup requires approved scope. No payment submission.
6. A matching unpaid experiment proves only this fixture's nonzero tax calculation parity. Paid settlement, refunds, receipts, actual tax policy, and production isolation remain separate release gates.

## Still required before any execution
Trusted experiment controller and durable evidence store; authoritative provider rate assignment validation; isolation from existing webhook handlers and test customer flows; actual account and API verification; explicit owner authorization with precise scope. No executable Stripe adapter is included here.

## Offline lifecycle fixture (M.7)
The local state candidate accepts one plan, one manifest binding, and one observation, then terminates. Copies of input and history are isolated from caller mutation. This is in-memory only, not a durable ledger or proof of provider origin. Never use it to authorize a provider request. Before execution select a trusted operator-controlled persistent store with restrictive permissions, atomic create-only records, independent digest retention, crash/ambiguous-operation reconciliation, and a reviewable append-only history. A lost process must not be treated as permission to retry.

## Local journal candidate (M.8)
Offline POSIX file journal retains a plan digest, session manifest digest and terminal state in create-only, hash-linked files. Require a trusted private persistent directory and independently retained expected head. Test only with disposable local fixtures. The journal does not compute or authenticate the caller's plan digest, retain complete evidence payloads, prevent privileged deletion/rewrite, or provide distributed locking. A failed write or inconsistent chain requires manual reconciliation; do not restore or retry automatically. No hosted path, account, credential or actual provider action is selected or authorized.

## Manual rate evidence (M.9)
Require the independently retained manual-rate ID and exact fictional percentage, test mode, exclusive and active status, and experiment identity. A normalized fictional assignment must include each positive line exactly once, with the expected rate only on taxable lines. The basic documented Checkout line-list response alone does not establish rate assignment; do not synthesize assignments from amounts or planned settings. Actual authoritative assignment evidence and verified account provenance are prerequisites to a provider experiment. This is a fixture contract, not a Stripe adapter.

## M.10–M.13 preflight status
Read-only sandbox account, configured webhook destinations and deployed source guards inspected; customer v13 matches repository, legacy v28 retains its older guard and must not be redeployed just to remove drift. Existing sessions all zero-tax; expanded taxes arrays were empty. A separate GET-only candidate requires four fixed pinned-version requests (account, exact unpaid fictional session, exact rate, complete expanded line list), explicit injected transport and bounded sanitized evidence. The echoed API version header and nonzero expanded shape remain unproven; reject missing or unexpected evidence. No write path. An actual existing-record compatibility probe with a trusted scoped credential and durable evidence retention must precede any separately approved create operation. Never pass credentials through chat or commit them.

## Integrated evidence candidate (M.14)
The offline integration extracts rate identities from expanded tax objects instead of manufacturing assignments from amounts or local policy; checks per-line amounts, exact manifest, rate and calculator parity, and request trace labels; emits a sanitized ordered report and evidence digest. Only mock inputs have been tested. The caller must retain independently anchored expectations and complete evidence; this report is not a signature, cannot grant execution permission, and is not yet persisted or bound to the journal head. Before actual execution, verify the pinned version and shape, select a trusted host and approved credential, and obtain separate explicit authorization.

### PH-053M.14a — projection type correction
- 65121fd cloud verify 149003393272 failed TS2339 because the generic scalar projection erased literal keys when spread into typed line objects; schema passed, browser and Vercel build failed. Do not count M.14 as accepted.
- Preserve literal projection keys with a generic Record<K,Scalar> and explicit scalar narrowing; no expansion of allowed values. Added regression for malformed amount_tax projection and fail-closed integrated rejection. New CI pending. No provider, runtime, DB, gate, credential, scheduler or production change. Hold M.15 until verified.

## Local report retention (M.15)
The sanitized integrated evidence report is written create-only and fsynced before a v2 matched journal entry binds its exact byte digest. A read requires a separately retained journal head; missing, changed or orphaned payloads fail closed. The v2 fixture refuses old v1 records; there is no deployed journal to migrate. Two files are not a single atomic transaction: an orphan or interrupted write requires manual reconciliation and never authorizes a retry. Trusted POSIX host and directory ancestors, independent anchor retention, complete original quote/calculator and creation provenance storage, and approved scoped credentials remain prerequisites. No provider execution permission.

## Operator compatibility probe (M.16, staged)
Use a trusted local Node 22.13+ POSIX host and a verified checkout. Existing restricted test key only; no new credential authorized. Use the Stripe sandbox dashboard to select an existing expired unpaid Menu V2 customer-test session with zero tax. In a private terminal set POTHEAD_TAX_READ_KEY via a hidden local input (never paste into chat, source, shell command history, or logs). Run:
```sh
node --experimental-strip-types scripts/tax-sandbox-compatibility-probe.mjs "$POTHEAD_EXISTING_TEST_SESSION_ID"
```
The session ID is supplied locally, not committed. The probe performs at most three GETs and requires exact account, pinned response version, request IDs, expired/unpaid zero-tax scope and expanded empty taxes arrays. It prints only sanitized findings, no checkout URL, key or customer information. Unset the key afterwards. If any check fails, stop; do not retry automatically or broaden key permissions. An absent version header is an evidence gap, not proof of a version mismatch. The probe is a prerequisite, not manual-rate/nonzero-tax acceptance. No execution until code and host are verified. If no already-existing restricted sandbox key is available, obtain separate approval for a credential before continuing. 
