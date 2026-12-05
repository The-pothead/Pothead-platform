# Release 0.2 — cloud foundation

Working implementation checklist; retain the original roadmap and reconcile its exact acceptance criteria before closing any milestone.

| ID | Scope | Status |
|---|---|---|
| PH-010 | Cloud infrastructure | Core smoke tests passed; isolation gate open |
| PH-011 | Next.js / TypeScript application | Pending |
| PH-012 | Database schema and menu | Pending |
| PH-013 | Owner authentication | Pending |
| PH-014 | Ordering and pickup scheduling | Pending |
| PH-015 | Cloud deployment and regression testing | Pending |

## PH-010 evidence (2026-12-05)
- [x] Private GitHub repository readable; push/admin permissions reported.
- [x] Dedicated Vercel project accessible, linked to correct repository.
- [x] Dedicated Supabase project ACTIVE_HEALTHY; SELECT 1 returned 1.
- [x] Supabase production environment variable names present in Vercel (runtime URL/public key verified via health probe; other values not inspected).
- [x] Public schema has no tables before implementation.
- [x] Verify commit-triggered deployment of initial scaffold (main commit 58335f0ef0014a0fc776527022159e3641db390a; Vercel deployment dpl_96KNbjsx2fS2SsA5irX8qqGGW2NG, READY). Full Next.js application build remains PH-011.
- [x] GET https://the-pothead.vercel.app/ returned HTTP 200 and coming-soon page.
- [x] GET https://the-pothead.vercel.app/api/health returned HTTP 200 and {"status":"ok"}; probe verifies expected project URL and calls Supabase Auth health using configured public key. No credentials or upstream details returned.
- [ ] Test authenticated application database reads/writes after schema and policies exist.
- [ ] Establish preview/development isolation before testing writes.

## Release gates
- Owner-only operations require server-side authorization; RLS enforced.
- Prices and pickup capacity validated server-side; concurrent reservations cannot oversell.
- Repeat submissions idempotent; cancellations and payment events reconciled.
- No live payment capture until tested, configured and explicitly approved for launch.
- No production test orders or customer data until isolation is established.
