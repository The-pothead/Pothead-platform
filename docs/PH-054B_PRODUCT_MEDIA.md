# PH-054B1 — Flagship product media handoff
Owner supplied authentic Pot of Gold photo (IMG_3735.webp) and video (IMG_3733.mp4), authorized for storefront use Dec 8 2026. Source photo 1152x1536. Original 8.9-second portrait video 512x910. Optimized silent H.264 MP4, faststart, no embedded metadata, 1,096,526 bytes. Photo prepared as WebP 107,854 bytes; no compositing or invented ingredients. Assets are supplied separately as Pothead-Product-Media.zip; binary transfer to GitHub is pending.
 
## Exact destinations (development branch only)
- public/brand/food/pot-of-gold.webp — SHA256 49e16ef10b4d364b5cfb977396fc5a24fa114b858dde1bb9d3c5816f42bce2e1
- public/brand/food/pot-of-gold.mp4 — SHA256 3ddc90324c86a313258b4b8a73069b8cf4366fb6e649c4515614254a4511dde2

Once both are committed, verify media type and source bytes, then set lib/product-media.ts photo and video fields to their /brand/food/... URLs. Registry remains null until upload confirmed; no broken images or fake stock placeholders. Photo is priority responsive Next Image, video is optional muted controls/playsInline, preload none; no autoplay. Original mascot fallback remains available while waiting. Header CTA and discovery availability remain driven by existing source of truth. $12.99 is base preview catalog price only, not a drop quote.

Stock imagery for remaining signatures is approved as a direction but not yet obtained/licensed. Record per-image provenance and label representative stock. Do not attach another product's photo to a signature or borrow copyrighted restaurant photos.
 
## Acceptance
Review 320/390/768/1280 + 1440 at actual preview once registered; verify portrait crop preserves potato, optional video only plays on user action, no broken media, layout and keyboard access, reduced-motion preference, no navigation/ordering regression. Existing browser test fixture verifies fallback, not real media until registered. No production changes or new payment actions.
