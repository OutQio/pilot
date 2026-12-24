# Changelog

All notable changes to this project. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versioning loosely follows [SemVer](https://semver.org/) — but since this is
an unpacked Chrome extension we bump pragmatically (patch for fixes, minor
for new features, major for breaking UX).

The current shipping version is at the top of [`manifest.json`](./manifest.json)
and echoed in the build stamps at the top of `background.js` and
`content_copy.js`. Both must stay in sync.

---

## [5.9.1] — 2026-12-24

### Fixed
The audit's low-priority list:
- **Prices with thousands marks.** «1 299» (space, no-break or thin space)
  read as 1, and «1.299» in a page's price box read as 1.3; both are now
  1299. Kuwaiti, Bahraini and Omani prices keep three decimals (1.299 KWD),
  and structured data still treats the dot as a decimal point.
- **Readable panel.** Text is now 10–12 px instead of 8–10.5 px. The English
  «COPY» / «PASTE» step badges are gone (the steps are numbered in Arabic),
  and the panel no longer names the machine or tool («الآي ماك», «Upscayl»,
  «Gemini») in its progress and hint text.
- **Hub address must be https**, for saving and for the connection test, so
  the team key never travels in cleartext.
- **Hub (1.0.1) skips jobs nobody is waiting for.** A request that Cloudflare
  already gave up on (524 after 100 s) no longer runs, so one slow upscale
  doesn't make every job after it late. Needs a redeploy to the iMac.
- **Panels in two windows stay in sync.** A Copy or Clear in one window's
  side panel now updates the other's preview and photos, so Paste never
  pastes a product the panel isn't showing.
- Barcodes stored as JSON numbers get their lost leading zeros back; a Copy
  that fails partway no longer hands back the previous product; image logs
  in the service-worker console show the real source size instead of 0×0.

## [5.9.0] — 2026-12-24

### Changed
From the product audit's "should fix" list:
- **Short paste message.** A paste now shows a headline plus only the lines
  that need action (warnings, errors); everything else folds under
  «التفاصيل». Developer terms in it («s-input», «shadow DOM», «.ql-editor»)
  are replaced with plain Arabic. The Copy message keeps only warnings — the
  preview badges already show photos, description, price, barcode, and now
  brand and MPN too.
- **Visible reasons.** A disabled switch says why right under it (no Gemini
  key, no rules, no team key) with a link to Settings, and Paste says to
  copy a product first. These used to be hover tooltips only.
- **Settings no longer wipe choices.** Saving Settings while the panel is
  open used to clear the photo picks and reset the rewrite switch; now only
  what Settings control changes.
- **Settings page:** a section with unsaved edits is marked «غير محفوظ» and
  leaving the page asks first; error messages stay until the next action;
  it uses the Pilot colours like the panel; Save comes first in each button
  row; the 👁 no longer covers the start of a key; the rules boxes stay
  editable when rewrite is off. The Gemini and rewrite cards now describe
  paste-time rewriting (Copy hasn't used Gemini since 5.3.0), and «النافذة»
  wording is now «لوحة Pilot».

### Fixed
- **Titles keep their real parts.** A trailing «- …» part is cut only when
  it names the store (og:site_name or the domain), so «iPhone 13 - 256GB»
  and «براند - نوع - لون» stay whole.
- **The cover always gets the template.** If photo #1 fails to download,
  the first photo that does becomes the cover and gets the white square
  template, instead of a raw gallery shot.

## [5.8.4] — 2026-12-24

### Changed
- **Rewrite writes descriptions that sell, following Salla's own
  description prompt** (Salla merchant tools, prod-desc-001). Gemini now
  works out internally who buys the product and why, opens with the problem
  it solves, turns each feature into a benefit and the feeling behind it
  (FAB), writes concrete, sensory details instead of generic lines,
  reassures only with what the source says (warranty, origin, returns, box
  contents) and ends with a clear call to buy. «جودة عالية», «الأفضل»,
  «منتج رائع» and «نقدّم لكم» are banned, and nothing may be assumed. The
  store's own rules still decide the structure and the Khaleeji dialect.

## [5.8.3] — 2026-12-10

### Fixed
From a full product + code audit:
- **Tags, brand, photo ALT text and opening the SEO panel now actually run
  in a real paste.** The paste script ran in Chrome's isolated extension
  world, where Salla's form components expose none of their properties, so
  those steps failed silently (text fields still filled via a fallback). It
  now runs in the page's own world.
- **Descriptions can't carry code into the Salla admin.** Inline event
  handlers (`onerror=…`) and `javascript:` links are stripped at Copy and
  again right before Paste, and the HTML is built in an inert `<template>`.
- **Copy and Paste can't run twice at once** (double-click, or Copy during a
  Paste), and saving Settings mid-paste no longer re-enables the button.
- **Description images no longer crowd out the text Gemini rewrites**, and
  a description with many embedded images no longer hits Chrome's 10 MB
  storage limit (`unlimitedStorage`).
- **Real product photos are no longer thrown away** because their address
  happens to contain a junk word ("silicone-case" had "icon",
  "google-pixel" had "pixel"); plain words now match only as whole words.
  Gallery links to the full-size photo (WooCommerce) no longer count as
  links to another product.
- **Long upscales and Gemini retries no longer abort the paste.** The
  background worker is kept awake while the job runs instead of being
  stopped by Chrome after ~30 s idle.

## [5.8.2] — 2026-12-10

### Changed
- Developer tooling only — nothing changes in how Pilot works. ESLint 9 → 10
  and globals 15 → 17 (dev dependencies, lock file regenerated), and the CI
  workflow's `actions/checkout` and `actions/setup-node` v4 → v7. Replaces
  Dependabot PRs #19, #21, #22 and #23, which conflicted with each other.

## [5.8.1] — 2026-12-10

### Fixed
- **Copy on a page Chrome won't let extensions read** (`chrome://extensions`,
  the new tab page, the Web Store, other extensions) showed Chrome's raw
  «Cannot access contents of the page» error. Since the side panel stays open
  across tabs, this was easy to hit. Copy now checks the tab first and says
  in Arabic to open the product page, plus how to allow Pilot on all sites if
  a normal store page is refused.

## [5.8.0] — 2026-12-06

### Added
- **Paste fills the fields Salla's product quality score counts.** Salla rates
  every product 0–100 (the «الجودة» column in Products). Paste now also fills:
  - SEO page title (≤ 70, dropping whole « - » parts before cutting a word),
    SEO description (≤ 155, ending on a full sentence so Google doesn't show
    one cut mid-way) and URL;
  - subtitle and tags (3–5). An existing store tag with the same name is
    reused; only a tag the store doesn't have yet is created, and it then
    appears in the store's tag list;
  - the model number (MPN), copied from the source page;
  - the brand, copied from the source page and picked only when the store
    already has a brand with that name (Pilot never creates one);
  - a promo title, set once in Settings → performance (empty = skip, max 25).
  With rewrite ON, Gemini writes the SEO fields, URL, subtitle and tags in the
  same call. With it OFF, the SEO title and description come from the
  product's own name and description text, and an English title gives the URL.
- **ALT text on every pasted photo.** With rewrite ON, Gemini writes one per
  photo from the product name and description (the cover names the product,
  the rest each add a different feature). Without it, the product name is
  used, numbered after the cover. Pilot sets it on each photo once Salla has
  finished uploading (waits up to 45 s) and says if any were missed.
- **Rewrite follows Salla's content guidance**: the name states the product
  type plus brand / model / key spec (no internal codes); the description says
  what it is, its main features, how it's used and who it's for, with
  material, sizes and box contents when the source has them. The store's own
  rules still take priority, and Gemini is told not to invent facts.
- **The store's rewrite rules are built in** (`default_rules.js`): title rules,
  description rules and the three examples come with Pilot, so rewrite works
  as soon as a Gemini key is set. Rules saved in Settings replace them;
  saving all three boxes empty brings the built-in ones back.
- After Copy, the popup shows the brand and MPN, and warns when there are
  fewer than 4 photos or no description (Salla deducts 12% for that).

### Changed
- **Pilot opens in Chrome's side panel instead of a popup.** Clicking the
  toolbar icon opens it at the side of the window, and it stays open while you
  move between the source store and Salla, so a long upscale no longer stops
  when you click the page. It fills the panel's width, and when you save
  Settings in another tab it picks them up without reopening. Needs Chrome 116
  or newer (was 103).
- The upscale switch's badge reads «HD» instead of «جديد», and the settings
  button shows a gear instead of a sun-like icon.
- Removed the quick-pick buttons (الكل / الغلاف / الصغيرة / لا شيء) above the
  upscale thumbnails. Tap the photos themselves; which ones start ticked is
  still set in Settings → Pilot Hub.
- Only the cover photo starts ticked for upscaling (was: small ones only).
  A choice already saved in Settings is kept.
- Gemini rewrite output budget raised from 2048 to 3072 tokens for the extra
  fields.

### Fixed
- **Rewrite no longer fails when Gemini is busy.** Pilot used
  `gemini-3-flash-preview`, a preview that Google now lists as legacy and
  gives no capacity guarantee, so even a paid key got «This model is
  currently experiencing high demand» (HTTP 503). The main model is now the
  stable `gemini-3.6-flash` (tested live with the store's rules), with the
  preview kept as the backup. Every Gemini call retries once on a busy
  answer (429 / 5xx) and moves to the backup after that, or straight away
  when a model times out or has been removed (404). The paste message says
  when the backup was used, and only if both fail does it say to try again
  in a minute.

## [5.7.0] — 2026-12-06

### Added
- **Pick which photos to upscale.** With «تكبير الصور بدقة أعلى» on, the popup
  shows a thumbnail of every copied photo with its size; tap to choose exactly
  which ones go to the iMac, or use the quick buttons الكل / الغلاف / الصغيرة /
  لا شيء. Small photos (below the Settings limit) have a pink size label.
- **Upscale settings** in Settings → Pilot Hub: amount (×2 / ×3 / ×4), max
  size after upscaling (1000–2000 px), what counts as small, which photos start
  ticked, and the default quality.
- **File-size cap per photo** (Settings → performance, default 300 KB). Every
  WebP Pilot hands to Salla — cover and gallery, upscaled or not — has its
  quality stepped down (0.92 → 0.70 floor) until it fits, without resizing.

### Changed
- Upscaling is size-aware: the hub is asked for scale × the photo's longest
  side, capped by the max-size setting, and a photo that wouldn't grow by at
  least 20% is skipped instead of round-tripping to the iMac.
- The popup no longer remembers quality / "small vs all" between pastes; it
  starts from the upscale settings each time (on/off is still remembered).

### Fixed
- **Copy takes only the product's own photos.** On Salla stores an extra 500 px
  copy of the cover (from the page's share preview) was added as the last
  photo, because Salla gives each size a different file name; sizes are now
  matched by the original upload name. The share-preview image is used only
  when the page has no recognised gallery, and the whole-page scan no longer
  runs when the gallery was found, so single-photo products stop picking up
  the payment logo, brand logo and store logo.

## [5.6.0] — 2026-12-05

### Added
- **Copy the price and barcode.** Copy now also reads the product's current
  selling price (with its currency) and its barcode (GTIN / EAN / UPC), and
  Paste puts them into Salla's **السعر** and **الباركود** fields.
  - Price: JSON-LD offers → microdata → Open Graph price meta → Amazon's
    price box. Handles Arabic digits and both decimal styles. Sale price wins
    over a listed "was" price.
  - Barcode: JSON-LD / microdata `gtin*` / `isbn` (incl. ProductGroup
    variants) → labelled spec rows (Amazon "EAN"/"UPC", «الباركود») → a
    Salla-style `sku` that is itself a 12–14 digit barcode → Shopify's
    `/products/<handle>.js` (the variant on screen, else the first in stock).
    Only 8/12/13/14-digit codes with a valid check digit are accepted.
  - The popup shows both after Copy and warns when the price isn't in riyals.
    A missing price or barcode is skipped and never fails the paste. Salla's
    separate GTIN field is left alone.

## [5.5.0] — 2026-12-04

### Added
- **Image upscaling with Upscayl, on your iMac.** A new switch in step 2,
  «تكبير الصور بدقة أعلى», sends small source photos to the **Pilot Hub** before
  they're processed. Choose *الصغيرة فقط* (under 800 px) or *كل الصور*, and *سريع*
  or *أعلى جودة*. Upscaled images then go through the same cover template and
  gallery re-encode as before, so invariant #3 is unchanged. If the iMac can't be
  reached, the original photos are used and the paste status says why.
- **Pilot Hub** (`hub/`): a zero-dependency Node server on the iMac, under its
  own macOS user `pilot`, behind the `pilot` tunnel at `pilot.ranin.dpdns.org` (kept off biteora.com) and a team key.
  It runs one job at a time and refuses inputs that would take longer than
  Cloudflare's 100 s limit. See `hub/README.md`.
- Settings section **تكبير الصور — Pilot Hub**: hub address, team key and a
  connection test.

### Changed
- **Renamed to Pilot · بيلوت** with a new identity: a lime arrow logo on black,
  hot pink used only as an accent, and the Alexandria typeface bundled in
  `fonts/`. The popup and options page are restyled, the icons are regenerated
  (16/32/48/128), and the popup footer reads its version from the manifest.
  Brand assets and their generator are in `brand/`.

## [5.4.9] — 2026-04-27

### Fixed
- **Image #2 was the same as image #1, un-normalised.** DOM scrapers sometimes
  emit the same URL from multiple sources (e.g. `#landingImage` AND
  `og:image`). Added `urls = [...new Set(urls)]` at the start of
  `fetchImagesBatched`. SW console now logs `🧹 deduped N duplicate URL(s)
  before fetch` when it kicks in.
- **Gallery images came out distorted.** Hardened `reencodeAsWebP` with
  `imageOrientation: 'from-image'` (honour EXIF rotation),
  `premultiplyAlpha: 'none'` (preserve PNG transparency edges), and a 2000 px
  longest-side cap (avoids `OffscreenCanvas` memory issues on huge source
  photos).

## [5.4.8] — 2026-04-26

### Changed
- Gallery images (#2..N) are now **also re-encoded as WebP**, but at original
  dimensions and framing (no crop, no resize). Previously they passed through
  with the source format. Already-WebP sources still pass through untouched.

## [5.4.7] — 2026-04-26

### Changed
- **Image normalisation now applies only to the cover image (#1).** Gallery
  images preserve their original framing — important for detail shots,
  infographics, and lifestyle photography that shouldn't be auto-cropped.
- Cover-image margin set to 15% per side (≈ 70% product fill).

## [5.4.5] — [5.4.6] — 2026-04-26

### Changed
- Iterated on the cover-image margin while matching the target store's brand
  template: 10% → 5% → 15%.

## [5.4.4] — 2026-04-26

### Changed (and reverted in next minor)
- Mistakenly interpreted the brand template's 3×3 alignment grid as a hard
  cage and set padding to 33%. Resulting product was tiny on the canvas.
  Reverted in 5.4.5.

## [5.4.3] — 2026-04-26

### Changed
- Image normaliser now uses **height-fit** scaling (with width-clamp fallback
  for ultra-wide products) so every cover image shares the same top/bottom
  baseline in the listing grid. Previously was longest-side fit, which made
  product heights inconsistent.

## [5.4.2] — 2026-04-26

### Fixed
- **Gemini sometimes returns trailing prose after the JSON object**, breaking
  `JSON.parse(text)`. Added `parseGeminiJson` with a 3-strategy fallback:
  direct parse → brace-balanced extraction (find first complete `{...}`) →
  diagnostic log. Tested against 5 real failure modes (clean, trailing prose,
  concatenated objects, markdown fences, braces-in-strings).

## [5.4.1] — 2026-04-26

### Added
- Per-image normalisation diagnostic logs in the SW console (`🎨 normalised
  image #N: ...`).
- Rewrite outcome surfaced in the final paste status — silent rewrite
  failures can't hide behind a green "paste OK" message.

## [5.4.0] — 2026-04-26

### Added
- **Image normaliser.** Cover image gets auto-cropped (white/transparent
  edges removed), centred on a 1000×1000 white canvas, re-encoded as WebP at
  q=0.92. Implemented with `OffscreenCanvas` + `createImageBitmap` in the
  service worker. Knobs in `IMAGE_NORMALIZE_DEFAULTS` constant.
- Toggle in Options: **🎨 تطبيق نمط الصور (قص + مربع + WebP)** (default ON).

## [5.3.0] — 2026-04-25

### Changed (BREAKING UX)
- **Removed Gemini extraction from the COPY step.** Copy is now always
  DOM-only and instant — no API call burned per copy. AI was unreliable for
  images on Amazon (hallucinated CSS-sprite identifiers as URLs), and the
  user often wants to copy from several stores in a row before deciding
  whether to rewrite.
- **Added rewrite toggle to the PASTE card.** When ON, sends the
  already-extracted title + description (≈ 2 KB) to Gemini with the saved
  rules + examples — ~5x smaller prompt, ~3x faster than the old
  extract+rewrite-in-one-call path.
- New `aiRewrite` background action paired with `buildRewriteOnlyPrompt` in
  `background.js`, separate from the legacy `aiExtract`. Legacy path retained
  for backward compatibility during partial reloads.
- Removed obsolete "تفعيل Gemini عند توفر المفتاح" checkbox from Options.

## [5.2.1] — 2026-04-25

### Fixed
- **Amazon scan returning duplicate or unrelated images.** Scoped the
  whole-HTML scan to Amazon's `#imageBlock_feature_div` (or its variants)
  instead of the whole document, so colour swatches and "frequently bought
  together" tiles no longer leak into the gallery.

## [5.2.0] — 2026-04-25

### Added
- **Amazon whole-HTML scan + thumbnail-ID synthesis.** Amazon's image gallery
  is JS-driven (`#landingImage` mutates on hover, alt-angle thumbs are 40 px,
  ImageBlock data lives inside `<script>` tags with `\/`-escaped slashes).
  The scraper now walks the entire document HTML, regexes out every
  `https://*amazon*/images/I/<ID>` occurrence, and synthesises the bare
  full-size URL for each unique ID (`https://m.media-amazon.com/images/I/<ID>.jpg`).
  Recovers all alt-angle images on amazon.sa without simulating clicks.

## [5.1.0] — 2026-04-23

### Audit fixes from initial review
- Gemini API key sent via `x-goog-api-key` header (was URL query string,
  leaking to network history).
- `embedDescImages` rewrite now scopes to `<img src>` regex callback (no
  more substring collision when URLs share prefixes).
- `extractJSON` replaces the greedy `/\{[\s\S]*\}/` parser with a
  brace-balanced + string-aware walker.
- `isSallaTab` parses `URL.hostname` with strict suffix match — `evil.com/?ref=salla.sa` is now correctly blocked.
- `paste_salla.js` `success` now requires `imagesOk`; walks prototype chain
  for the Stencil descriptor (handles s-input subclasses).

### Universal scraper coverage
- Selectors for Shopify (Debut, Brooklyn, Dawn), WooCommerce, Magento 1+2,
  BigCommerce (Cornerstone), Amazon (`#feature-bullets`, `#aplus`),
  eBay (`#vi-desc-maincntr`).
- `<picture><source srcset>` parsing — picks highest-resolution descriptor.
- `srcset` on `<img>` parsed for highest descriptor (numeric `w`/`x`).
- Lazy-load attributes expanded: `data-large_image` (WC), `data-image-large`,
  `data-hi-res`, `data-thumb`, `data-srcset`. Checked in resolution-priority
  order (high-res → srcset → lazy → src).
- `imgSize` falls back to `width`/`height` attributes when `naturalWidth` is 0
  (lazy-loaded images no longer dropped).
- `pointsToOtherProduct`: universal heuristic that filters images wrapped in
  `<a>` links to other product pages (recommendation tiles).
- `urlQuality`-based dedup-and-upgrade: when two URLs share a dedup base,
  keep the better one (non-proxy wins, larger size wins).
- `decodeUrlEntities`: strips `&amp;`/`&quot;`/`&lt;` from URLs before
  processing (JSON-LD `<script>` content is raw text — JSON.parse won't
  decode entities even though they're almost always wrong inside a URL).
- `<picture>` support, microdata (`itemprop="image"`), `og:image:secure_url`
  / `twitter:image` fallbacks.
- E2E validated against 9 reachable live sites.

## [5.0.0] — 2026-04-23

### Added
- Initial release. Chrome MV3 extension. Copy + paste with optional Gemini
  AI extraction.

---

## Conventions

- **Bump the version in three places** when you ship a change: `manifest.json`
  `version`, the `console.info('[ProductCopier] background.js build X.Y.Z (...)')`
  line at the top of `background.js`, and the matching line at the top of
  `content_copy.js`. The build stamps are how staleness is diagnosed in the
  service-worker console.
- **Patch (5.4.x)** — bug fixes, small UX tweaks, additional site support.
- **Minor (5.x.0)** — new feature surface, breaking UX change behind a flag.
- **Major (x.0.0)** — breaking architectural change.
