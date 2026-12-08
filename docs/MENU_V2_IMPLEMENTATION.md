# PH-050 — Master Menu V2 implementation
Source: owner-supplied The Pothead Master Menu Configuration Specification V2 (December 2026), 7 pages. V2 supersedes all previous draft menu names, prices, portions and modifiers.

## PH-050M1 — isolated customer builder
- Versioned baseline in lib/menu-v2.ts: seven products and 27 topping ingredients with exact eighth-ounce weights; 3 sides, 7 drinks, $5.99 combo, $0.50 per side container.
- /menu preview-only route (production returns 404). Each individual potato can be customized and edited in a draft bag. No API requests, reservations, payments, stock mutations or contact collection. Tax is not yet calculated.
- Price/weight calculator and acceptance fixtures. Demo availability and dessert are explicitly fictional. Four potatoes per draft reflects existing sandbox capacity, not a new commercial limit.
- Provisional policies from V2 p.4: swap uses original slot weight, one extra per included slot, one new topping per distinct ingredient, collisions rejected, no container for removed portion. Notes limited to 500 characters for preview UX. Owner validation still required; no commercial activation.

## PH-050M2 — persistence and owner configuration
Build additive migrations for catalog/version snapshots, stable ingredient keys and recipe quantities, owner edit/duplicate/archive, per-drop enabled items, explicit approved omissions, dessert identity/verified allergens/servings, shared ingredient stock, independent sides/drinks and configurable limits. Preserve all existing paid orders; do not seed or overwrite active legacy drops. Migrate old units explicitly and preserve exact weight measures.
## PH-050M3 — authoritative order and stock contracts
Validate untrusted requests at the server; never trust browser subtotal or stock. Bind quote to selected drop and immutable menu revision. Revalidate availability, counts, prices, omissions and eligible combo drink/dessert before reservation. Compute applicable tax with approved configuration, persist line-level ingredient/placement/notes and exact charges; ensure Stripe idempotency and unchanged retry payloads. Add prepared stock, sides/drinks/dessert, containers and jumbo potato/skin-prep requirements to atomic reservations and eligible release. Update kitchen tickets, prep totals, receipt, refund/report and inventory views. No live activation until cross-role tests pass.
## PH-050M4 — acceptance and launch gates
Run all V2 p.7 examples, concurrent stock contention, stale quote rejection, cancellation/release, Stripe amount/snapshot replay, kitchen line fidelity, owner edits/history, mobile accessibility and real sandbox end-to-end. Confirm owner open decisions: replacement weights/collision policy; jumbo raw weight and grease/salt amounts; prepared yields, costs and packaging; verified allergens/cross-contact; dessert/tea/lemonade yields, ice, water/side/drink limits; tax and stock lifecycle. Do not invent unapproved values or expose a standalone dessert SKU.
