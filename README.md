<p><img src="brand/logo/pilot-lockup-dark.png" alt="Pilot · بيلوت" width="360"></p>

# Pilot · بيلوت

*Formerly Product Copier → Salla (AI).* Chrome extension that copies a product
from any e-commerce page and pastes it into Salla's `Add Product` form — with
optional Gemini-powered Arabic rewriting, brand-template image normalisation,
and optional photo upscaling with Upscayl on your own Mac (the Pilot Hub).

> Originally built for one Salla store's data-entry team. Open-sourced so
> any team running a Salla store can fork, adapt the rewrite rules + image
> template to their own brand, and ship their own.

**Current version:** 5.8.0 · **Manifest:** MV3 · **Min Chrome:** 116

---

## 🛠️ Starter kit for vibe coders

This isn't a finished product. **It's a working starter kit you fork and
have Claude develop further** — new features, new sites, new models, new
brands, whatever your store needs.

You can already use it as-is (Salla store + Gemini rewrite + image
template). What makes it a good starter is everything around the code:

- 📐 [`CLAUDE.md`](./CLAUDE.md) is the project memory Claude reads
  automatically. Invariants, file map, extension points, "where each
  knob lives" pointers, and the symptom→fix table — so when you ask
  Claude to build a feature, it knows exactly where to plug in.
- 🧩 [`.claude/commands/`](./.claude/commands/) ships 6 slash commands
  for the common jobs (setup, configure, test, troubleshoot, release,
  extend). Auto-discovered by Claude Code.
- 🛡️ CI on every PR — `node --check` + ESLint + a custom version-stamp
  consistency check. Branch protection on `main` blocks any merge that
  would break the build, so vibe-coding doesn't introduce silent
  regressions.
- 📋 [`CONTRIBUTING.md`](./CONTRIBUTING.md) + PR template + Conventional
  Commits + CHANGELOG flow — Claude follows this end-to-end when you
  say "ship it", so your fork stays clean even if you never touch the
  code yourself.

### The expected flow

1. **Fork** this repo on GitHub (one click)
2. **Clone** your fork, open it with [Claude Code](https://claude.com/claude-code)
3. **Build** — describe what you want, let Claude write the diff,
   review it, ask for changes, approve
4. **Ship** — Claude opens a PR, CI runs, you merge

You're directing the build, not writing the code. Claude does the
JavaScript. You do the product thinking.

### Option A — Claude.ai (web app, no install)

Paste `https://github.com/OutQio/pilot` (or your fork URL) and type one of these:

| What you want | What to type |
|---|---|
| **Build a new feature** | `Add CSV bulk-import: a new tab in the popup that lets me paste a list of product URLs, then runs Copy+Paste on each one. Plan it first, show me the diff, then implement.` |
| **Add a site the scraper misses** | `Scraping doesn't work on <site>. Visit a product page, figure out the DOM pattern, add a site-specific path in content_copy.js.` |
| **Switch the AI model** | `Replace Gemini with Claude Sonnet 4.6 via the Anthropic API. Update background.js + options.js + the test endpoint, keep responseMimeType-equivalent JSON output, bump version.` |
| **Reshape the brand template** | `Change image normalisation to 1200×1200 with 8% margin and a #f5f5f5 background. Update IMAGE_NORMALIZE_DEFAULTS, bump the version, run CI.` |
| **Tune the rewrite voice** | `My store is https://<your-store>. Sample 5 products, derive rewrite rules in my voice, then suggest improvements to the existing rules in my saved storage.` |
| **First-time install** | `Set me up with this Chrome extension end-to-end.` |
| **Test it works** | `Test it on this product: https://<a-product>.` |
| **Fix a problem** | `Something's wrong: <what you see>. Help me figure it out.` |
| **Ship the changes** | `Bump a patch, update CHANGELOG, open a PR, merge once CI is green.` |

For each of these Claude already knows the file map, the invariants
(version bump in three places, responseMimeType+thinkingBudget required,
no Gemini in the copy step, …), and the PR + CI flow — all from
`CLAUDE.md`.

### Option B — Claude Code (CLI, slash commands)

```bash
git clone https://github.com/<your-username>/pilot.git
cd pilot
claude
```

Then any of:

| Command | When |
|---|---|
| **`/setup`** | First-time install of the extension |
| **`/configure-store <storefront-url>`** | Auto-derive rewrite rules from a live catalog |
| **`/test-on <product-url>`** | Copy+paste smoke test |
| **`/troubleshoot <symptom>`** | Diagnostic flow |
| **`/extend <what-you-want>`** | Plan + implement a new feature |
| **`/release <patch\|minor\|major>`** | Version bump → CI → PR → merge |

---

## What it does

1. **Copy** — Scrape the title, description, product images, price,
   barcode (GTIN / EAN / UPC), brand and model number (MPN) from any
   e-commerce page (DOM-only, instant, no API call). Universal — battle-tested
   on Amazon (incl. amazon.sa), eBay, Allbirds (Shopify), Extra, Jarir,
   Carrefour KSA, Lulu Hypermarket, Hnak, Jomla, plus generic Salla / Shopify /
   WooCommerce / Magento / BigCommerce.

2. **Paste** — Open Salla's `Add Product` page and click Paste. Optional
   toggle:

   - **`✍️ إعادة كتابة بأسلوب متجرك`** ON → Gemini rewrites the title +
     description in Arabic in your store's voice, using saved style rules
     (e.g. "title format: brand-Arabic - product type+spec - colour").
   - Toggle OFF → original DOM-extracted text goes in as-is.

   The price and barcode go into Salla's **السعر** and **الباركود** fields
   exactly as the source shows them (no currency conversion). If the price
   isn't in riyals, the panel warns you to check it before saving.

   **Salla quality score.** Salla scores every product 0–100 (the «الجودة»
   column in Products). Paste also fills the fields that score counts: SEO
   page title, SEO description, URL, subtitle, tags, MPN, photo ALT text, the brand (only
   when your store already has it) and an optional promo title from
   Settings. With rewrite ON, Gemini writes them and follows Salla's
   guidance for names and descriptions; with it OFF, the SEO title and
   description come from the product's own name and text. After Copy, the
   panel warns when there are fewer than 4 photos or no description.

3. **Image normalisation** — The cover image is auto-cropped (white/transparent
   edges removed), centred on a 1000×1000 white canvas with 15% margin, and
   re-encoded as WebP. Gallery images keep their original framing but are also
   re-encoded as WebP (with EXIF orientation honoured + a 2000 px longest-side
   safety cap).

4. **Upscaling (optional)** — Toggle **`تكبير الصور بدقة أعلى`** in step 2 and
   tap the photos you want sharper (the cover starts ticked; Settings can change that); they're sent
   to the **Pilot Hub**, a tiny server on your Mac that runs
   [Upscayl](https://github.com/upscayl/upscayl) on its GPU, before step 3
   runs. Settings control the amount (×2–×4), the max size after upscaling,
   what counts as small, and fast vs best quality. Photos that wouldn't grow
   by 20% are skipped, and every saved WebP is kept under a per-photo size cap
   (default 300 KB). If the hub can't be reached, the originals are used.
   Setup and operations: [`hub/README.md`](./hub/README.md).

---

## Install (developer mode)

1. Clone or fork this repo:
   ```bash
   git clone https://github.com/OutQio/pilot.git
   cd pilot
   ```
2. Open `chrome://extensions` → toggle **Developer mode** ON
3. Click **Load unpacked** → select the cloned folder
4. Verify version says **5.8.0** under the extension name
5. Click the extension icon to open the Pilot side panel → **⚙️** → paste a Gemini API key from
   [Google AI Studio](https://aistudio.google.com/app/apikey) → click **اختبار**
   to confirm

> **No Web Store install yet.** This is an internal tool published as source.
> If you want a packaged build, run any zip command on the repo root and load
> that in Chrome.

---

## Configure for your store

The image normaliser and the rewrite rules are the two main customisation
points.

### Image template

Edit `IMAGE_NORMALIZE_DEFAULTS` at the top of `background.js`:

```js
const IMAGE_NORMALIZE_DEFAULTS = Object.freeze({
  size       : 1000,         // output square edge length in px
  paddingPct : 15,           // margin per side (15 = product fills ~70%)
  bg         : '#ffffff',    // background colour
  format     : 'image/webp', // output mime type
  quality    : 0.92,         // 0..1 — webp quality
  // ...
});
```

Reload the extension to pick up changes.

### Rewrite rules + examples

Open the extension's **Options** page. Three text areas:

1. **قواعد العنوان** — title rules. Length, format, language, what to
   include/exclude.
2. **قواعد الوصف** — description rules. Sections, tone, length, formatting.
3. **أمثلة من متجرك** — 2-3 real product examples (title + description) from
   your store, pasted as-is. Gemini learns the voice from these.

**Worked example (Khaleeji-Arabic store style):**

- **Title:** `<البراند بالعربية> - <نوع المنتج + المواصفة الرئيسية> - <اللون>`
- **Description:** 4-5 sections — bold title repeat, marketing intro
  paragraph, bullet list under `المميزات الرئيسية:`, optional bullet list
  under `المواصفات التقنية:` (`key: value.` format), closing paragraph
  under `ليش ممكن تشتريه؟`.
- **Tone:** Saudi / Khaleeji colloquial — `ليش`, `يبغى`, `اللي`, `تجي`,
  `تخليك`, `تقدر`, `عشان`, `وين`.
- **No** emoji, **no** prices, **no** comparisons to other stores.
- Tech terms transliterated to Arabic (`تايب سي`, `أموليد`, `ماج سيف`),
  but model numbers + standards stay English (`Qi2`, `IP68`, `GPS`,
  `AMOLED`).

To derive your own ruleset: sample 3-5 product pages from your store's
public catalog, observe the recurring patterns, paste them into the
example textarea verbatim, and write the rules in plain Arabic above.

---

## Daily usage

| Step | Action |
|---|---|
| 1 | Open any product page (Amazon, eBay, supplier site, anything with a `<h1>` and `<img>`s) |
| 2 | Click the extension icon — Pilot opens in Chrome's side panel and stays open as you switch tabs → **`📋 نسخ من هذه الصفحة`** |
| 3 | Open `https://s.salla.sa/products/new` |
| 4 | In the same side panel, toggle **`✍️ إعادة كتابة`** as desired → **`✅ لصق البيانات في سلة`** |
| 5 | Salla form is filled in; review + click Salla's own Save button |

---

## Live-tested platforms

| Site | Status | Notes |
|---|---|---|
| **Amazon (incl. amazon.sa)** | ✅ | Whole-page scan scoped to `#imageBlock_feature_div`. Synthesises bare `<id>.jpg` URLs from each visible thumbnail — recovers all alt-angle images without simulating clicks. |
| **eBay** | ✅ | `s-l<n>` size-suffix dedup; description from `og:description` fallback. |
| **Shopify** (Allbirds tested) | ✅ | `<picture><source srcset>` parsed; `_500x500` dedup. Recommendation carousels filtered via `pointsToOtherProduct`. |
| **WooCommerce** | ✅ | `data-large_image` attribute supported; srcset highest-`w` wins. |
| **Generic Salla / Magento / BigCommerce** | ✅ | Standard JSON-LD + microdata + selector chain. |
| Various KSA stores (tested live) | ✅ | All produce clean title + description + images. |
| AliExpress, Shein | ⚠️ | Anti-bot blocks the scrape in headless test browsers. Works in a normal Chrome user session. |

The DOM scraper has 4 layers (gallery selectors → JSON-LD → microdata →
full-page fallback) plus a 5th Amazon-specific path. URLs go through
`computeImageBase` for canonicalisation (host normalisation, size-variant
stripping, query-param dropping) and `urlQuality` to prefer non-proxied
originals over CDN-resized versions.

---

## Documentation

| Doc | When to read it |
|---|---|
| [`README.md`](./README.md) | You are here. Install + usage + worked example + live-tested sites. |
| [`CLAUDE.md`](./CLAUDE.md) | Auto-loaded by [Claude Code](https://claude.com/claude-code). Fast project memory: file map, invariants to preserve, common tasks, symptom→fix table. |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | Required rules for contributing — branching, commit format, version-bump, pre-merge checks. |
| [`CHANGELOG.md`](./CHANGELOG.md) | What changed in each version. |
| [`SECURITY.md`](./SECURITY.md) | How to report a vulnerability. |

---

## Tech stack

- **Chrome Extension Manifest V3** — service worker, content scripts,
  declarative permissions
- **Google Gemini API** — model `gemini-3.6-flash` (stable; falls back to
  `gemini-3-flash-preview` when busy or unavailable), with
  `responseMimeType: "application/json"` for structured output and thinking
  switched off (`thinkingLevel: "minimal"`)
- **OffscreenCanvas + createImageBitmap** — service-worker-side image
  processing for the brand template
- **Vanilla JS** — no build step, no bundler, no framework. Edit a `.js`
  file → reload the extension → done.

---

## Contributing

Forks welcome. Open issues for bugs / questions. PRs follow the template at
`.github/PULL_REQUEST_TEMPLATE.md`.

If you're using Claude Code, the repo ships with a `CLAUDE.md` that gets
auto-loaded as project memory — just run Claude Code from the repo root and
it'll know the codebase before you ask anything.

---

## License

[MIT](./LICENSE) — fork it, sell it, ship it. Just don't blame me.
