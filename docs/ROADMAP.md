# Release 0.2 — cloud foundation

Working implementation checklist; retain the original roadmap and reconcile its exact acceptance criteria before closing any milestone.

| ID | Scope | Status |
|---|---|---|
| PH-010 | Cloud infrastructure | In progress |
| PH-011 | Next.js / TypeScript application | Pending |
| PH-012 | Database schema and menu | Pending |
| PH-013 | Owner authentication | Pending |
| PH-014 | Ordering and pickup scheduling | Pending |
| PH-015 | Cloud deployment and regression testing | Pending |

## PH-010 evidence (2026-12-05)
- [x] Private GitHub repository readable; push/admin permissions reported.
- [x] Dedicated Vercel project accessible, linked to correct repository.
- [x] Dedicated Supabase project ACTIVE_HEALTHY; SELECT 1 returned 1.
- [x] Supabase production environment variable names present in Vercel (values not yet verified).
- [x] Public schema has no tables before implementation.
- [ ] Verify commit-triggered build/deployment of actual application.
- [ ] Verify Vercel runtime connects to intended Supabase project, without exposing secrets.
- [ ] Establish preview/development isolation before testing writes.

## Release gates
- Owner-only operations require server-side authorization; RLS enforced.
- Prices and pickup capacity validated server-side; concurrent reservations cannot oversell.
- Repeat submissions idempotent; cancellations and payment events reconciled.
- No live payment capture until tested, configured and explicitly approved for launch.
- No production test orders or customer data until isolation is established.
