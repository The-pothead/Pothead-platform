# PH-054A1 — Visual baseline and prioritized findings
Scope: preview development branch, no runtime redesign, no commerce modifications.
Source baseline 7119f96018b35d5de7f57b3c40315aa68fdeef83. PR #7 isolated Chromium browser acceptance run [48208021458](https://github.com/The-pothead/Pothead-platform/actions/runs/48208021458), success, artifact ph050-ui-audit (16238612731). Cloud alpha 48208021237 success.
Reviewed 48 screenshots (12 screen/state families x 320,390,768,1280 widths; viewport height 850). Local disposable fixture with intercepted fictional API responses, NOT direct live protected Vercel capture. First-viewport contact sheets reviewed at all widths. Full-page screenshots exist; not every lower-fold element individually reviewed. Screenshot scroll position can differ from route top because of prior test actions (notably brand-home after clicking My order; the selected tab in that capture is not proof of a bug). No Safari, real device, screen-reader or measured contrast audit yet. No user credentials or production access used.

## Verified baseline coverage
| Screen/artifact family | Observations | Coverage status |
|---|---|---|
| home | Alternate local/prototype branch uses SiteNav with different labels than branded discovery | rendered, not live production |
| brand-home | Bud hero, clear main copy, limited food presence; much of first mobile viewport devoted to masthead, intro and illustration | rendered fictional/no drops |
| crew | Approved art strong; directory takes significant first-fold space; narrow wrapping needs refinement | rendered |
| menu-customizer | Dense text and rectangular portion controls; desktop summary clear; very long page | rendered fixture menu |
| bag | Legacy guest fixture, sticky mobile checkout bar and nav coexist in tested view | rendered legacy only |
| checkout | Legacy guest fixture, multiple headers/progress card, pickup CTA below first viewport | rendered legacy only |
| receipt | Legacy order status and stepper, tiny/wrapped progress labels at 320px | rendered legacy only |
| character-states | Correct character for confirmed/preparing/ready/collected and suppression on cancel/refund | rendered state specimen, not V2 tracker |
| overview | Severe dark-on-dark KPI tiles; owner mobile header/control stack consumes first viewport | rendered |
| owner-menu | Dense editor and repeated button styling, squeezed at tablet | rendered |
| kitchen | Clear workspace title but large header/control stack before queue on narrow phone | rendered legacy scope |
| brand-owner | Editor appears dense; full-page capture taken after prior actions so sidebar not in first crop at some widths; no missing-sidebar claim | rendered |

## Findings and closure
P1 major, P2 meaningful polish, P3 enhancement. Status OPEN unless stated.
| ID | Severity | Evidence and issue | Required fix / test | Phase |
|---|---|---|---|---|
| UX-001 | P1 | overview 320/390/768/1280: dark ink numbers and muted labels on dark tile background, practically unreadable | correct semantic foreground/background in source of truth; verify normal text 4.5:1, large text 3:1; light/dark OS, focus and hover; no metric changes | A2/A3 quick repair or G |
| UX-002 | P1 | home vs brand-home and source SiteNav/ExploreNav: competing labels/layouts, CustomerNav without drop uses generic /menu | shared navigation contract; preserve selected valid published drop; keep legacy access explicit; test all route/anchor states and back/forward | A3 |
| UX-003 | P1 | menu-builder source local draft/bag state, no verified restoration across V2 routes; existing guard preserves current edit only when staying | scoped non-sensitive draft persistence, catalog/drop validation and predictable edit/back; never persist capability/PII or reuse stale totals; fixture test | A3/D |
| UX-004 | P2 | brand-home 390/1280 + source text-only home signatures/menu cards: food not visually central; hero reads as character poster | use licensed representative food art, strong editorial layout with Bud as supporting voice; verify art rights/crop, food and CTA above fold | B/C |
| UX-005 | P2 | 320 legacy bag/checkout/receipt: progress labels break into awkward fragments, multiple headings and repeated bordered panels | responsive concise steps, accessible full labels, avoid broken words; keep required notices and steps | D/E |
| UX-006 | P2 | menu-customizer 390/1280: plain text rows and extensive vertical form (4556px mobile full capture); little visual grouping | progressive grouping, visible summary, ingredient affordances and selective thumbnails, measured scrolling/task effort; no quote arithmetic change | D |
| UX-007 | P2 | owner overview/menu/kitchen/brand at 320/390: stacked brand, dropdown, private status, links, refresh, and headings delay operational content | compact workspace header, purposeful nav, clear refresh status, prioritize task content; keep sign out and preview context | G |
| UX-008 | P2 | three imported stylesheets and color token overrides; likely contributor to UX-001, not causal proof until CSS inspection | consolidate tokens and documented component variants, remove only verified obsolete rules; preserve print and mobile | A2 |
| UX-009 | P2 | receipt/tracker UX: previous operator needed refresh, source polling ends after ~60s; existing snapshot legacy only | verified delayed return fixture, focus/visibility refresh and bounded pending messaging; never mark paid based on browser return | E; coordinate PH-053 |
| UX-010 | P3 | crew first fold: directory and CTA precede lead profile, dense on narrow screen; existing approved character art is a strength | curate hierarchy, compact directory, editorial character chapters; preserve seven identities and jump accessibility | F |
| UX-011 | P2 | V2 menu catalog/bag/pickup/receipt and other owner sections lack original image coverage despite test assertions | expand disposable screenshot capture; verify V2 tracked paid/pending/refunded and redeemed receipt separately; report gaps | A1 |
| UX-012 | P2 | mobile/desktop sample at 1280 not 1440, no Safari, reduced motion full experience, manual keyboard or actual preview protected route observation | additional review and test matrix; do not infer visual pass from CI | A1/H |

## Evidence expansion
Commit 11360265e12fd0d0715bdf03caa03805756b2d28 adds 15 screenshot checkpoints at existing successful test steps across the same four widths: menu catalog, V2 bag, V2 checkout, empty V2 recovery, drop discovery, Spud Pond, Secret Stash, inventory, finances, payments, notifications, orders, drops, settings (15 checkpoints includes the captured owner orders/drops/settings; count 15). No new API calls, no real payment or production access. Existing assertions unchanged. Expected 108 screenshots total if run passes (48 original + 60 new). Do not mark new evidence verified until CI completes and artifacts are inspected. V2 paid/pending/refunded tracker, redeemed receipt, actual protected preview, 1440px and Safari remain open. 
## Next
A2 design token/component specimens and navigation contract. First visual correction: KPI contrast defect with measured ratio and screenshot proof. Then shared nav and shell. User visual checkpoint before broad redesign. Preserve all PH-053 release gates and existing payment functionality. 
