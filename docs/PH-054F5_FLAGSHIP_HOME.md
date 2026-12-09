# PH-054F5 — Flagship homepage
- Four-slide locally hosted carousel (actual Pot of Gold and labeled representative photographs).
- Auto-rotation every 8 seconds only while visible, not focused, hovered, paused, reduced-motion, or film-open. Manual buttons, dots, swipe, pause/play. No autoplay video.
- First-session welcome popup with nonmodal dismissal, sessionStorage keyed by publication revision, reopen button and no personal data.
- Owner > Brand & promotions > Load brand content > Bud welcome popup. Reserved existing promotion key `bud-welcome`, character Bud, homepage placement. Save draft or Publish content; archiving restores default. Existing publication API, no migration. No automatic publication of new content. The default is used if public brand content is unavailable.
- Existing checkout routes, published drop availability, pricing and payment gates unchanged. Preview only.
- Browser acceptance covers default and published greetings, dismissal, reopening, owner save, carousel controls, reduced motion, preserved video and existing navigation.

## PH-054F6 follow-up
Removed the tappable hero mascot and inline video player at owner request. Retained the original video file, photo carousel, and editable welcome popup. The popup can be reopened through an unobtrusive text-only footer control. The original asset is not requested by the homepage. Fixed the observer fallback lint failure and wait for reduced-motion control changes in browser tests.
