# The Pothead — PH-054 Master Design Brief & Execution Roadmap
Version 1.0 · December 8, 2026 · Development branch only
Baseline: PR #7, bc31d40db60bb253f4ba4ba1c7633b47b89b8330
Status: Design direction and source-based preliminary audit; rendered visual acceptance not yet performed.

## 1. Design mandate
The Pothead should feel like a flagship digital experience for a nationally established restaurant: craveable food, effortless ordering, an unmistakable retro-comic identity, and the confidence of a thoughtfully engineered product. Do not impersonate other brands. Borrow interaction principles (clear customization, responsive feedback, disciplined hierarchy), not visual assets or trade dress. Make the customer feel hungry, oriented, in control and certain their order is correct. Every screen, including recovery and error states, deserves the same craft.

**Creative direction: premium editorial diner meets a living comic universe.** Food is the hero; illustration is the voice; navigation is the infrastructure. Use contrast, scale, crop, visual rhythm, confident type and restraint rather than excessive borders, badges, gradients or motion. Use photography to sell food and illustration to tell stories. Avoid generic SaaS cards, excessive pill shapes, walls of explanatory copy and decoration around transactional inputs. Aesthetic quality cannot override truthful availability, security or accessibility.

## 2. Scope and non-negotiable boundaries
- PH-053 payment hardening is paused, not closed. Preserve docs/PH-052_PAYMENT_ACCEPTANCE_AUDIT.md and its release gates. The $13.99 natural expiry acceptance is pending at this brief's baseline. Do not alter Stripe, Supabase migrations, worker jobs, gates, prices, portion rules, stock arithmetic, tax, pickup capacity, fulfillment, auth, receipt authorization or payment truth as part of PH-054. Presentation-only refresh improvements may be separately tested without modifying payment semantics.
- Preview branch only. No main merge, production deployment/promotion, live payment, real customer data, or disabling protective preview notices. Retain compact visible sandbox warnings and explicit fictional contact/test-card instructions where required; consolidate redundant copies, not safeguards.
- Preserve owner-approved character identities, logos, phrases and brand palette. No new brand promise, unsupported reviews, false popularity, sales claims, availability or menu photos presented as authentic. No invented locations, opening hours, loyalty rewards or functions.
- All changes incremental, each checkpoint independently reviewable, tested and reversible. User approves visual direction at A and the customer ordering experience before expanding to owner surfaces.

## 3. Visual identity / proposed token contract
Use approved Brand Standards v01 values already implemented in app/brand-v01.css. Proposed usage below; verify contrast in rendered context before acceptance.

| Token | Value | Purpose |
|---|---|---|
| Brand red | #B82D25 | Primary actions, editorial accents, identity |
| Cream | #F5E8D0 | Warm overall backdrop |
| Ink | #25221E | Text, icons, strong framing |
| Paper | #FFF9ED | Forms, receipt, selected content panels |
| Soft | #EEE0C4 | Secondary surfaces |
| Rule | #CDBFA3 | Quiet separators, not sole focus or selected indicator |
| Muted | #66594C | Supporting copy |
| Gold | #E9A72C | Comic editorial highlights; dark ink over gold |
| Dark red | #92231E | Primary hover/active |
| Russet/olive/denim/purple/pink | #96613C / #78804C / #426A8B / #87549A / #D77B8E | Character-specific accents, not universal action colors |

Keep Bowlby One SC display, Barlow Condensed labels/section kickers and DM Sans interface/body as already loaded by next/font. Do not add fonts casually. Proposed scale: display 44–76px responsive with deliberate line breaks; H2 28–44; H3 20–26; body 16–18; utility 14–16; label 12–14 (not vital information at tiny sizes). Use DM Sans for forms, prices and dense owner UI. Tabular numbers for totals. Limit uppercase to short editorial labels. Body leading 1.45–1.6; headline leading tuned to approved font.

Spacing tokens 4/8/12/16/24/32/48/64/96px. Mobile gutters 16–20; desktop 32–48. Proposed content widths: 1200–1280px editorial, 1120–1200 ordering, 560–680 checkout/form; owner workspace fluid. Use 8–12px control radius, 12–16px image/card radius as appropriate; comic frames may be square and ink outlined. Avoid applying comic borders and shadows to all components. Quiet elevation, clear separation, strong focus outlines. Native color scheme consistent; keep kitchen print monochrome. No blanket CSS reset or unscoped changes that affect commerce/owner/print.

### Shared UI contracts
Create typed semantic components or audited shared styles for shell/header/footer, nav, button (primary/secondary/tertiary/destructive), form fields, option cards, stepper, section header, image, product card, availability state, sticky action bar, bag badge, dialog/drawer, toast/status, skeleton, empty/error states, receipt, owner table/filter/status. One source of tokens and variants; document migration path out of legacy CSS instead of appending another uncontrolled override layer. Keep domain logic in existing modules. Focus, disabled, selected, pressed, loading, error, success and long labels all documented. Use icons consistently at 20–24px; no icon-only action without accessible label.

## 4. Photography and asset strategy
Stock imagery is allowed as a temporary editorial placeholder, not a claim that it depicts an exact recipe. No stock acquired by this brief. Acquire only legally usable commercial imagery from verified sources; record original source URL, creator, license/terms, access date, permitted modifications, asset filename, alt text and mapped placement in asset manifest. Avoid watermarks, competitor marks, recognizable people without appropriate rights, hotlinking or scraping copyrighted restaurant menus. Use descriptive placeholders if no honest match exists; disclose representative photography unobtrusively near menu imagery. Do not misrepresent ingredients or portion sizes; no fake customer food photos.
Art direction: real baked russet, split skin, fluffy center, identifiable toppings, steam only when believable, warm side lighting, rich appetizing colors and neutral/dark food styling; avoid fries, sweet potatoes or loaded wedges as substitutes. Use similar plate/background/lighting for menu set. Hero landscape 16:9/3:2 with mobile art-directed crop; card 4:3; thumbnails 1:1. Preserve approved mascot WebP assets, do not replace them with stock cartoons. Local responsive optimized AVIF/WebP with fallback, explicit aspect ratio, next/image or equivalent, sensible sizes, lazy noncritical images and prioritize only actual LCP asset. Keep image mapping keyed to recipe identity and editorial placement so real photography can replace it without markup or pricing changes.
Create initial photo shot list: hero signature, six signature item representations, build-your-own, drinks/sides/dessert category visuals, close detail of potato skin and toppings, eventual real curbside/lifestyle shots. Ingredient thumbnails only where visual identification benefits selection and images accurately match ingredient; do not require dozens of generic stock images.

## 5. Navigation architecture and state contract
Current source has ExploreNav and SiteNav with different destinations; CustomerNav wraps ExploreNav but defaults to generic /menu without drop context. Target is one customer navigation contract, with shared destination definitions and context-aware resolver, and a deliberately separate owner shell. Proposed destination order: Home, Menu, Drops, Explore, My order. Bag is persistent context action (desktop header, mobile sticky action/bag access) not a competing sixth bottom tab. User must approve exact nav labels and whether Drops remains a separate tab. Keep owner access in quiet footer or explicit owner shell, not consumer primary nav.
- Home -> / ; Menu -> selected published drop menu if valid, otherwise discover menu and choose open drop; Drops -> clear pickup-release destination; Explore -> character universe and crew; My order -> verified checkout/recovery hub when available. Preserve existing route compatibility and preview guards. Never silently switch to legacy guest checkout or owner rehearsal menu.
- Resolve active destination from actual route/hash/context, not arbitrary click. Deep links, refresh, browser back/forward and focus/scroll restoration work. Section anchors account for sticky header. Logo returns home without losing confirmed order access. No duplicate overlapping primary navigation.
- Mobile: consistent top identity bar and five labeled bottom destinations, minimum 44px hit area, safe-area insets, no content hidden behind bottom nav, keyboard-aware sticky actions. Desktop: stable wordmark, nav and bag/order utility, no excessive scrolling. Full-screen customization may use contextual back/close with predictable persistent navigation access; don't trap users.
- Maintain draft and bag across safe route changes using scoped non-sensitive client persistence, keyed by drop and catalog version, with explicit reset/revalidation. Existing authoritative server reservation remains source of truth; never store pickup PII, capability secrets, receipt codes, payment URLs or provider evidence in local/session storage. Prompt only for actual loss of unsaved work; do not disable existing navigation guard until replacement tested. No silent conversion of drafts across drops/versions, no duplicate reservations or checkout submissions.
- Payment return remains verified status read; pending is never paid. Maintain receipt/recovery link, status uncertainty messaging and the original payment resume action. No new payment request from navigation.

## 6. Page-level preliminary source audit and redesign plan
Evidence is source review, not screenshot observation. Route inventory includes changed pages in PR and known owner route; A must verify all active routes, redirects and conditional states using browser captures. The same URL may have multiple distinct screen states.

| ID / Surface | Source finding or inspection focus | Target / acceptance |
|---|---|---|
| A01 global shell | layout imports globals.css, storefront-brand.css, brand-v01.css; overlapping token/selector history | one token authority, shared shell, separate owner shell; audit old CSS and print |
| A02 home / | brand-home uses mascot-led cover, text-only signature previews, long drop/universe/order sections; alternate Home branches use SiteNav | cinematic food-first hero + Bud; clear live drop or unavailable state; photo signatures; curated comic rhythm; CTA above fold; no false ordering |
| A03 drop selection /#drops | current release cards show dates, location and status; nav context varies | concise date/time/location/availability and one action; sold out/no windows clearly distinct; drop context carried |
| A04 menu /menu and customer=1&drop | cards show labels, description, toppings and prices; no product photography in card markup | visual grid, section tabs/filter if useful, consistent price/description, honest unavailable state; preview vs published menu distinct; visible bag |
| A05 Spud Lab /#spud-lab and menu experiments | published experiments embedded in homepage/menu | Dr. Mash editorial feature, genuine experiment number and availability; navigate directly to valid menu/drop; no fake specials |
| A06 Explore, Secret Stash, Pond, Crew | sections in brand-home and /crew | intentional chapter compositions, readable character stories, clear active destination and CTA; archive is historical, not available inventory |
| A07 customizer (MenuBuilder customize) | long ingredient groups, rows, portion controls, add-on jump links and right summary | clear progressive groups, visible selected ingredients and prices, meaningful thumbnails, sticky summary and primary add/edit action; no changes to quote rules |
| A08 bag (review) | local bag/extras state; review rows, separate sides/drinks, totals | concise item thumbnails, editable modifiers, quantity/removal confirmation if warranted, truthful subtotal and charges, clear continue; back preserves draft |
| A09 pickup and contact (checkout) | slot choices, pickup and vehicle fields, status-dependent branching | polished step hierarchy, time/timezone, minimal friction, labels/autocomplete, accessible errors; retain fictional data warning |
| A10 Stripe handoff and pending | customer-checkout-flow polls 12 times/5s; user reported refresh necessary | secure handoff, persistent pending state, status polling/visibility enhancement isolated and tested, no premature success or repeated charge |
| A11 order confirmation/tracker /checkout | paid state mounts CustomerTrackingPanel; verifies real fulfillment, polls | rewarding Betty moment only when confirmed; pickup first, progress timeline, reference, visible receipt; cancellation/review/unknown separate |
| A12 receipt/recovery /checkout/receipt | saved-receipt has issue/reveal/redeem, private code handling | clean receipt hierarchy, accessible code controls, private warning, clear expiration and recovery errors; never expose code in analytics |
| A13 legacy /guest, /guest/checkout, /guest/recover | route compatibility and old SiteNav; verify actual access gates | align visual shell where safe; legacy explicitly distinct and not promoted; preserve valid old order recovery |
| A14 owner /owner sign-in | SiteNav and guarded canonical auth | uncluttered secure sign-in; no private data before auth; preserved error states |
| A15 owner overview/orders | owner sections are client panels and existing metrics/actions | stable workspace sidebar/topbar, task prioritization, verified V2 vs legacy scope, search/filter density; no fabricated KPIs |
| A16 owner drops/menu/inventory | DropManager, MenuV2Manager, StockManager, legacy details | consistent editors, explicit draft/published states, unsaved guards, responsive tables, validation and safe saves |
| A17 owner kitchen/pickup | customer and rehearsal panels, legacy kitchen | high-contrast readable queue, large controls, vehicle verification, status and print; preserve ticket/authorization |
| A18 owner finances/payments | actual route section=finances, ledger/refund and notification tabs | gross/refund/net distinctions, exact IDs and statuses, consistent filters; privileged/destructive controls remain guarded |
| A19 owner brand/promotions/settings | BrandManager and workspace settings | cohesive content editor and previews, state visibility, owner-only diagnostics and safety labels |
| A20 shared exceptional states | unavailable, no drops, sold out, stale, empty, network failure, 404, unauthorized, disabled gates | truthful useful next action; no dead-end or false success; branded but calm; include keyboard and reduced motion |

## 7. Character direction
Use registry in lib/characters.ts; names and experience assignments are already established.
- Bud the Spud / Spud Club: welcome and brand anchor; never imply loyalty program exists if unavailable.
- Dr. Mash / Spud Lab: featured experiments and genuine limited releases.
- Spudnik / Secret Stash: verified teaser content, playful mystery; no misleading scarcity.
- Buck Russet / Tater Territory: real drop and curbside pickup guidance.
- Betty Baker / Betty's Counter: customization hospitality, confirmed/preparing/ready moments only when supported by state.
- Sunny Sprout / Good Spud Society: appreciation after verified collection; community content only if actually published.
- Grumpy Gus / Spud Pond: archive and honest sold-out states; helpful next action remains primary.
Every placement answers: what job does the character perform? One lead character per meaningful moment, not repeated faces on every row. No mascot covering controls, overloading live regions or appearing on an uncertain/refunded success state. Comic panels in editorial surfaces; clean transaction surfaces. Preserve approved artwork and registry truth.

## 8. Motion and interaction
Proposed motion timings: tap feedback 100–150ms, selection/hover 120–180ms, drawer/step 200–280ms, restrained editorial reveal 250–400ms. Prefer opacity/transform, no layout-jumping parallax or scroll hijack, no autoplay audio/video. Reduced-motion mode disables nonessential transitions and animated scroll. Feedback is meaningful and accessible, no animation delay on order actions. Use focus management for modal, keyboard escape, focus restoration and status live announcements; skeletons keep final geometry; errors remain readable and actionable.

## 9. Execution roadmap and stage gates
| Phase | Work package | Exit gate |
|---|---|---|
| 054A1 | Full route/state inventory and baseline screenshot matrix; record actual issue severity and evidence | coverage ledger, current mobile/desktop captures, click-path tests |
| 054A2 | Token consolidation, component specimens, nav/state contract, food/mascot art direction and asset manifest | owner approves representative home/menu/checkout direction; no unapproved assets |
| 054A3 | Shared customer shell/nav, state preservation, controls and layout primitives | nav matrix green; deep links, back, refresh, bag, safe areas, keyboard, legacy safety preserved |
| 054B | Flagship home + drop discovery | food-first hero, real data, responsive editorial layout; user review |
| 054C | Menu discovery, signatures, lab, availability, imagery | stock manifest complete for included assets; scan/select tests; price/availability parity |
| 054D1 | Customizer sections and feedback | all portion/swap/side/combo/limit cases unchanged; price fixture parity |
| 054D2 | Bag, pickup details, secure handoff | edit/back/restore/drop switch, keyboard and existing sandbox flow acceptance |
| 054E | Confirmation, tracker, receipts and recovery | verified states/uncertainty/cancellation/receipt privacy; delayed status UI test |
| 054F | Character universe, crew, archive, campaigns | seven roles coherent; no false function/promotion; editorial vs transaction restraint |
| 054G1 | Owner shell, overview, orders, drops | responsive nav, state preservation, actual data scopes |
| 054G2 | Menu/inventory/kitchen/finances/payments/brand/settings | owner safety, stock and quote parity, kitchen print, dirty-state guards, all role gates |
| 054H | Cross-route polish, accessibility, performance, acceptance | visual diff review, CI and browser regression, owner signoff; PH-053 remains separate release gate |

Character and imagery direction begins in A, not delayed until F; F is the cohesion pass. Do not execute all phases at once.

## 10. Audit framework and acceptance scorecard
For each route/state capture at 390x844 mobile, 1440x900 desktop, 320px narrow and 768px tablet for layout stress; include iOS Safari and Chromium plus desktop keyboard. Verify 200% zoom/reflow, dark OS preference, reduced motion, slow network, long recipe/label/price, sold out, loading/error and empty states. Capture full page and first viewport; use synthetic details, mask private order IDs/codes/PII before retaining screenshots; do not expose Vercel protection bypass credentials. Capture screenshots using existing isolated browser workflow or approved protected preview access; if unavailable, explicitly mark unobserved and obtain user screenshots. No claim of visual pass based on source alone.
Record: audit ID, route/state, viewport/browser, screenshot reference, task/expected result, actual finding, severity P0 blocking/P1 major/P2 polish/P3 enhancement, proposed fix, dependencies, acceptance test, owner, status, before/after evidence. P0 security, payment truth, or lost order; P1 broken navigation, major accessibility or conversion blocker; P2 visible inconsistency; P3 optional delight.
Score 1–5 each: brand cohesion 20%, visual hierarchy/art direction 20%, navigation/task fluency 25%, responsive/accessibility 20%, feedback/performance 15%. Proposed gate 90/100 weighted and no dimension below 4/5 on key purchase pages, zero P0/P1, zero commerce regression; scoring is a review rubric, not a measured business KPI. Validate with owner and at least a few representative testers, not only designer judgment.

### Objective gates (targets, not current measurements)
- WCAG 2.2 AA as target; manual keyboard, screen reader smoke and contrast testing (4.5:1 normal text, 3:1 large/meaningful nontext); visible focus, labels, noncolor selected/error cues, minimum 44px internal touch-target standard. No horizontal overflow at 320px except intentional accessible data table; no obscured controls.
- Responsive first viewport includes brand, product or task, and clear next step. No layout shift caused by imagery or sticky bars. Aim for LCP <=2.5s, CLS <=0.1, INP <=200ms at 75th percentile when real measurement exists; prelaunch lab performance is a proxy and not proof of field performance. Budget above-fold image <=300KB where acceptable, not at the expense of legibility; audit full route payload and third-party scripts.
- Navigation acceptance matrix: home -> drops -> valid menu -> build -> bag -> checkout -> Stripe sandbox -> tracked order -> saved receipt; return/back, direct links, reload, edit, unavailable drop, no session, recovery, owner access. One authoritative amount; no duplicated submission or false paid/ready message. Test guest compatibility and owner auth separately. Do not execute additional actual sandbox payments unless authorized within existing test scope.
- Re-run cloud CI and isolated browser acceptance after each code tranche, add screenshot regressions to tested viewports; report exact commit, deployment, test results, known gaps. Owner visual checkpoint after A/B/C/D/E/G/H. Keep PH-053 separate and production blocked.

## 11. First tranche
A1 source review complete in part: navigation split, generic menu fallback, text-only product cards, layered CSS, short return polling, owner legacy/customer panels. These are source-derived concerns, not measured rendered defects. Full visual audit remains open. Next: capture baseline, verify route list including active owner panels and all guest/conditional paths, rank findings, create a representative design specimen and get owner feedback before implementation. No runtime changes in this brief.
