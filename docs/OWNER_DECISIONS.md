# Owner decisions — approved direction (2026-12-05)

Source: owner responses to D01–D07 in the roadmap and owner decision guide v1.2. This record governs the relevant implementation decisions; it is not a claim that features are implemented.

| ID | Owner decision |
|---|---|
| D01 | Keep software as cheap/free as possible for as long as possible. No new paid services or incremental cost commitments without owner approval. Maintain isolated test data without assuming a paid project is authorized. |
| D02 | Guest checkout is the default. Customer accounts and loyalty/rewards are optional future features, not launch requirements. |
| D03 | Six permanent menu items (The Po-Taco, The Classic, The Pot of Gold, The Pothead, The Hangover, The Hotbox). No permanent prices at this time; pricing must be editable and historically snapshotted. No open custom builds. |
| D04 | Initial pilot capacity: 25 **potatoes**, not orders. Subsequent initial drops: 40 potatoes. Default pickup intervals: 20 minutes (owner indicated a likely preference); slot capacity and pickup duration remain configurable and unconfirmed. |
| D05 | Sales opening/closing dates and times set at owner's discretion for each week's drops. Current maximum: four potatoes per order, enforced server-side; single drop per checkout. |
| D06 | Comprehensive inventory management covering orders, recipe-based ingredient quantities, packaging and all other inventory aspects. |
| D07 | One owner account; owner can access all business-management features. No public owner registration or additional staff accounts at launch. |

## Implementation implications (proposed technical approach, not additional approved business policies)
- PH-011–015: preserve guest checkout; enforce one-drop carts and four-potato maximum; atomic item/drop/slot limits; use editable capacity, interval and open/close settings. Plan inventory relationships from the initial schema, and implement full ledger/workflows in PH-020–024 before live sales.
- Store prices and recipe versions; snapshot confirmed order line data. Do not treat earlier example prices as final.
- Track purchasing, units/yields, on-hand/reserved/consumed stock, packaging, waste, stock adjustments, recipe cost, shopping/prep lists and reconciliation. Define physical consumption versus cancellation timing before launch.
- Owner-only authorization enforced server-side; changes affecting orders and inventory auditable. Full dashboard access does not imply permission to silently bypass integrity constraints.
- Customer identity model should allow future optional linking to accounts without requiring signup for launch.

## Remaining decisions
- D02 required contact fields; D03 actual recipes/portion sizes, allergens, descriptions, prices, whether any predefined exclusions or rotating specials are allowed; D04 per-slot potato limit and pickup duration; D07 explicit override/paid-order edit policies.
- D01 cost ceiling is qualitative; use no new paid resources absent approval, and establish safe environment isolation.
- D08–D14 still open: payment methods/holds/tips, tax/refunds/no-shows, notifications, pickup handoff, branding/domain, business readiness, pilot date/location/authorization. D14 pilot quantity is already set at 25 potatoes; order count may be lower.
- No live payments or actual customer data until prior release and legal/operational gates pass.


## Approved customer communication and pickup requirements — 2026-12-07
Owner created a separate Resend account and explicitly approved required first name, email, phone, vehicle make/model/color; optional last name and marketing consent; no customer registration; reminder 60 minutes before pickup. Use distinct unchecked email-marketing opt-in; no SMS marketing consent or sending until PH-041 policy and evidence. Vehicle information is for curbside order identification; active owner pickup queue only, not printed prep sheets. New guest reservation binds validated contact once; legacy sandbox orders are not backfilled. Preview only; no real customer data until release. Resend account creation is not API credential/sender verification or paid plan approval.


## 2026-12-07 — PH-042 pickup scope decision
Owner explicitly prefers vehicle identification and defers QR codes for now. MVP uses the already-required vehicle make, model and color with customer first name and optional last name; owner may confirm the order reference/name if vehicles are ambiguous. No mandatory customer pickup PIN, QR generation or scanner for this phase. Preserve existing private guest order access, owner-only active pickup lookup, secure vehicle corrections without changing order/payment/inventory facts, and duplicate-safe fulfillment. Future QR/PIN enhancement is optional post-MVP, not a launch blocker. This narrows PH-042 only; other acceptance and production gates remain unchanged.
