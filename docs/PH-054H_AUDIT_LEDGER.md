# PH-054H1 — Initial cross-route audit
Baseline commit 2fd186e824c079e591fb35643602cb958ebadb98, preview dpl_7dscqoZRhzF17kQ1x99tabFoCTVP. Production unchanged.
## Evidence
- Authenticated deployment HTTP GET (no customer/order mutations): /, /menu, /drops, /explore, /orders, /checkout, /checkout/receipt, /owner, /crew, /guest, /guest/recover, /guest/checkout?view=order returned 200. All had a single H1; owner rendered sign-in, not workspace data. Primary storefront routes had the five shared nav items with one correct active destination. Direct invalid customer-menu link and unknown route returned 404. HTTP/SSR evidence only, not visual proof.
- Baseline cloud alpha run 48223662109 passed. Browser run 48223662114 failed all four widths (320/390/768/1280) at owner welcome message field exact label; earlier steps reached owner brand editor. No claim of full browser pass.
## Findings
| ID | Severity | Finding | Resolution / verification |
|---|---|---|---|
| H-001 | P1 | Prefilled welcome message textarea exact accessible label not resolved in isolated browser test; publication acceptance blocked. | Explicit label, repeat owner draft/publish test. |
| H-002 | P1 | No skip link on customer menu, checkout, saved receipt, owner sign-in, legacy guest and legacy recovery. | Added focusable targets/skip links; keyboard menu assertion added; manual keyboard checks outstanding. |
| H-003 | P2 | Standalone empty order recovery incorrectly says Choose pickup, no direct alternatives. | Recovery-specific heading, receipt and drop exits; no change to checkout operations. |
| H-004 | P2 | Generic 404 / invalid menu with no useful branded recovery route. | Branded missing-page screen with drop/order exits on preview, home on production build; browser route assertion. |
| H-005 | Open | Full actual rendered visual review, iOS Safari/keyboard, 200% reflow, slow network, performance and contrast coverage not complete. | H2: collect and inspect rendered evidence; H3: owner acceptance. |
| H-006 | Open | PH-053 payment reliability deferred; no real payment acceptance performed in H1. | Separate gate, do not release production. |
## Coverage
Existing isolated Chromium browser suite covers menu, customizer, bag, pickup, navigation, homepage welcome/carousel, drops, explore, order hub, receipt states, owner overview/orders/drops/menu/inventory/kitchen/finances/payments/brand/settings; rerun after H1. Fixtures are not evidence of actual live payments or production security. Actual authenticated owner views not inspected via HTTP, only isolated owner fixtures. Full route inventory beyond changed and known active routes remains open. No screenshots visually inspected in H1. 

## H2 — rendered baseline inspection
Downloaded artifact 16246604394 from run 48223662114 (F6 commit 2fd186e). Inspected first-viewport contact sheets at 390px and 1280px for home, welcome, menu, customizer, bag, checkout, drops, order hub, explore, ready, refunded receipt, pending payment, overview, orders, drops, menu, inventory, kitchen, finances and payments; owner brand failure screenshot at 390px. These are isolated Chromium fixtures with fictional data, not authenticated live owner screens. Capture before H1; H1 changes are not included in these images. 
| ID | Severity | Observed finding | Corrective action |
|---|---|---|---|
| H-007 | P1 | On 390px Bud welcome capture, close control occupies the title area; long custom welcome copy at risk. | Reserve close-button row; add bounding-box non-overlap test. |
| H-008 | P2 | Home capture shows hero and photo mid-opacity animation, delaying crisp first impression. | Transform-only initial entrance, near-opaque photo reveal; settled first-fold screenshot. |
| H-009 | P2 | Owner mobile header consumes significant first-fold height before queue controls. | Compact logo and inline section selector; preserve 44px touch targets and sign-out. Test header height. |
| H-010 | P2 | Skip link appears in full-page owner screenshots even when not focused (fixed offscreen position relative to scrolled capture). | Clip unfocused link while preserving keyboard access. |
| H-011 | Verification | H1 browser run 48224343890 failed earlier due to existing exact /menu URL assertion after new keyboard skip hash. Cloud run 48224343880 passed. | Assert pathname independent of hash; rerun full suite. |
Remaining: full-page visual details, 320/768 captures, current-build before/after screenshots, actual iOS Safari, contrast and performance, owner sign-off. No claim of complete visual acceptance.

## H3 — functional/accessibility and lab performance
H2 cloud run 48224879753 and isolated browser run 48224879851 passed all four existing widths. H3 adds H-012 P1 potential initial receipt lookup vs recovery submission race: block reveal/redeem until initial lookup settles; mock delayed access, invalid/valid recovery and code reveal/hide. H-013 P2 manually reopened greeting lacked focus movement and collapsed control referred to absent element: focus close on explicit reopen, restore trigger on keyboard dismissal, do not steal focus on automatic greeting. H-014 P2 carousel observer previously considered even tiny intersection sufficient: enforce 35% visible, adjust responsive image sizes. Extend tests for pending refund/collected and long greeting on narrow short viewport. Record independent local lab samples under throttled network/CPU, not real-user Web Vitals; raw data artifact h3-performance.json. No new payment, database changes or production deployment. Browser acceptance and lab results pending; actual iOS Safari, manual screen reader, true zoom and production field metrics remain open.

## H4 — release readiness and final corrective pass (initial)
H3 cloud run 48225425629 passed; browser run 48225425670 not yet complete at time of this entry. H-016: manual campaign identifier could inadvertently switch the owner interface into the reserved Bud welcome editor. Track explicit editor selection and reject reserved identifier in ordinary campaign save before any request; isolated test confirms no save. H-017: homepage built-in standard base prices could be mistaken for selected-drop prices; explicitly label standard prices and direct customer to the authoritative drop-specific menu. No changes to actual prices, quote or payment rules. H4 gate remains open until final code/browser results, lab review and owner acceptance. Separate PH-053 payment reliability gate and real device/manual accessibility checks remain required. No production promotion.
