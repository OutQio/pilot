# CLAUDE.md

Project memory for Claude Code. **Read this first.**

For install + usage + worked rewrite example + live-tested sites, see
[`README.md`](./README.md). For contributing rules in human-readable form,
see [`CONTRIBUTING.md`](./CONTRIBUTING.md). This file is the fast-loading
summary of what to know before touching code.

---

## What this is

Chrome MV3 extension **Pilot · بيلوت** (renamed from `Product Copier → Salla (AI)`
in 5.5.0; log prefixes still say `[ProductCopier]`). Scrapes a product from any
e-commerce page → optionally rewrites the title + description in Arabic via
Gemini → pastes into Salla's `Add Product` form (handles Stencil custom
elements, Quill editor, FilePond uploader). Cover image is auto-formatted to
the store's brand template (square, white, centred, WebP); gallery images
keep their original framing but are also re-encoded as WebP. Optionally,
small photos are first upscaled by the **Pilot Hub** (`hub/`), a Node server
on the iMac that runs Upscayl.

---

## File map (everything is at the repo root — flat layout)

| File | Role |
|---|---|
| `manifest.json` | MV3 manifest; **`version` is the source of truth — bump when you ship** |
| `background.js` | Service worker. Message router (`fetchImages`, `aiExtract`, `aiRewrite`, `fetchDescriptionImages`), Gemini calls, image normaliser + WebP re-encoder (OffscreenCanvas), tolerant Gemini JSON parser. |
| `content_copy.js` | In-page DOM scraper, runs on the source product page. Outputs title, description, images, `price` (`{ amount, currency }`), `barcode` (check-digit-validated GTIN), `brand` and `mpn`. Has site-specific paths for Salla, Shopify, WooCommerce, Magento, BigCommerce, Amazon (incl. amazon.sa via `#imageBlock` whole-HTML scan + thumbnail-ID synthesis), eBay, plus a generic 5-layer fallback chain. |
| `paste_salla.js` | In-page Salla form filler. Three custom elements to handle: `<s-input>` (Stencil descriptor walk — title, `#price`, the barcode field found by its «الباركود» placeholder, and the Salla quality fields `#title`/`#description`/`#url` (SEO), `#subtitle`, `#promotional_title`, `#mpn`), `<s-editor>` (Quill via `ClipboardEvent`), `<s-uploader>` (shadow-DOM pierce + DataTransfer). Tags and brand are `<s-select>`s. |
| `popup.{html,js,css}` | The UI, shown in Chrome's **side panel** since 5.8.0 (`side_panel.default_path`; the file names are from the popup era). Step 1 COPY (DOM only) + Step 2 PASTE (with optional rewrite toggle). It stays open across tabs, so it re-reads Settings on `chrome.storage.onChanged`. |
| `options.{html,js,css}` | Settings page. Gemini key, rewrite rules + examples, performance toggles. |
| `default_rules.js` | The store's built-in rewrite rules + examples (`DEFAULT_REWRITE_RULES`) and `effectiveRewriteRules(saved)`. Loaded by `popup.html` and `options.html` before their scripts; rules saved in Settings replace it, and saving all three boxes empty brings it back. |
| `icons/` | 16/32/48/128 px PNGs, generated from `brand/` — don't hand-edit. |
| `fonts/` | Bundled Alexandria woff2 (Arabic + Latin subsets) + its OFL licence. Used by popup + options. |
| `brand/` | Pilot identity: `BRAND.md`, logo SVG/PNGs, icon PNGs, and `source/build-brand.mjs` that regenerates them. Not loaded by the extension. |
| `hub/` | **Pilot Hub** — `server.mjs` (zero-dep Node upscale server for the iMac), `keepalive.sh` (pilot's crontab), `deploy.sh` (run from the Mac), `README.md` (ops + rules for the shared iMac). |
| `CHANGELOG.md` | Version-by-version changes. |
| `README.md` | User-facing landing page (install + usage + worked rewrite example + live-tested sites). |
| `CONTRIBUTING.md` | Branching, commits, version-bump, pre-merge checks. |

---

## Invariants — preserve these unless explicitly asked to change them

1. **`manifest.json` version, `background.js` build stamp, and `content_copy.js`
   build stamp must stay in sync.** Bump all three together when shipping a change.
   The build stamps are `console.info('[ProductCopier] <file> build X.Y.Z (...)')`
   lines at the top of each file. They're how the user diagnoses
   service-worker staleness in the SW console.
2. **`GEMINI_MODEL` constant lives in TWO files** (`background.js` and
   `options.js`) and **must stay identical**. The comment above each occurrence
   says so. If you change the model, change both — including the
   `thinkingConfig` in `options.js`'s key test. `GEMINI_FALLBACK_MODEL`
   (used by `callGemini` when the primary is busy or removed) lives only in
   `background.js`.
3. **Cover image (#1) gets full normalisation. Gallery images (#2..N) get
   only WebP re-encoding (no crop, no resize beyond a 2000 px dim cap).** This
   is enforced in `fetchImagesBatched`: the first photo that downloads is the
   cover (fetched alone with normalise on), the rest go in batches with it off. Don't
   regress this — full normalisation on lifestyle / detail shots destroys them.
   The per-photo file-size cap (`settings.maxImageKB`, `SIZE_BUDGET` in
   `background.js`) only lowers WebP quality, never dimensions, for this reason.
4. **Copy step must NOT call Gemini.** Copy is DOM-only. Gemini was removed
   from copy in v5.3.0 because it hallucinates Amazon image URLs. Rewrite is
   strictly a paste-time decision via the popup toggle.
5. **API key goes in the `x-goog-api-key` header, never in the URL query
   string.** Same for both the test endpoint (`options.js`) and the live
   call (`background.js`).
6. **Generation config requires both `responseMimeType: "application/json"`
   AND thinking switched off** on every Gemini call. With thinking on, Flash
   models silently consume `maxOutputTokens` on hidden chain-of-thought
   before producing visible text — and the user gets `MAX_TOKENS` with empty
   body. The primary (`gemini-3.6-flash`) takes `thinkingLevel: 'minimal'`;
   the older preview fallback takes `thinkingBudget: 0`. Each entry in `GEMINI_MODELS` carries
   its own `thinkingConfig`, and every call goes through `callGemini`
   (retry on 429/5xx, then the fallback model).
7. **Gemini JSON parsing always goes through `parseGeminiJson` (never raw
   `JSON.parse`).** It tolerates trailing prose, concatenated objects,
   markdown fences, and braces-in-strings — all real failure modes seen in
   the wild.
8. **`paste_salla.js` is self-contained.** It runs in the page world via
   `chrome.scripting.executeScript({ world: 'MAIN', files: ['paste_salla.js'] })`
   — `world: 'MAIN'` is required (Salla's Stencil props/methods don't exist in
   the default isolated world; tags, brand and ALT silently fail there) — no
   imports, no popup-scope references. Don't introduce ES modules here.
9. **`content_copy.js` writes to `window.__copiedProduct`** in the isolated
   world (default for `chrome.scripting.executeScript`). The popup reads it
   back via a separate `executeScript` call. Don't change the global name
   without updating the popup reader too.
10. **Output filenames are `product-N.<ext>`** where `<ext>` comes from
    `mimeToExt(mimeType)`. Salla's uploader doesn't validate extensions
    strictly, but consistency matters for the data-entry team.
11. **Upscaling happens BEFORE normalise / re-encode and never fails a paste.**
    Only the photos ticked in the popup are sent (matched by URL, not index),
    at `maxDim = min(scale × longest side, upscaleSettings.maxOutput, 2000)`.
    `maybeUpscale` in `background.js` returns the original image on any error.
    Hub requests go one at a time through `viaHub` — a request queued behind
    others on the hub can exceed Cloudflare's 100 s limit (524).
12. **The team key goes in the `x-pilot-key` header**, stored at
    `chrome.storage.local.hub = { url, key }`. Never in a URL, never logged.
    `UPSCALE.defaultHubUrl` (background.js) and `DEFAULT_HUB_URL` (options.js)
    must match.
13. **The iMac is Biteora's production server.** The hub runs as its own
    macOS user `pilot`; never touch ali's PM2, Biteora's tunnel/config, or
    Ranin, and never put Pilot under the biteora.com domain (it's
    `pilot.ranin.dpdns.org`). Rules in `hub/README.md`.

---

## Common tasks

### Bump the version
1. Edit `version` in `manifest.json`
2. Update build stamp in `background.js` (line near `console.info('[ProductCopier] background.js build ...`)
3. Update build stamp in `content_copy.js` (line near `console.info('[ProductCopier] content_copy.js build ...`)
4. Run `node --check` on every JS file
5. Tell the user to reload the extension card and verify the build stamp in
   the SW console

### Tune the cover image framing
- All knobs are in `IMAGE_NORMALIZE_DEFAULTS` at the top of `background.js`:
  `size`, `paddingPct`, `bg`, `format`, `quality`, `bgThreshold`, `alphaThreshold`.
- The 2000 px dim cap for gallery images is `REENCODE_MAX_DIM` (separate
  constant near `reencodeAsWebP`).
- Keep the same `quality` (0.92) for cover and gallery so files look
  consistent.

### Add support for a new e-commerce platform
- Add CSS selectors to one or more of: `TITLE_SELECTORS`, `DESCRIPTION_SELECTORS`,
  `GALLERY_SELECTORS` (top of `content_copy.js`).
- If the platform has a unique CDN URL pattern that the existing
  `computeImageBase` doesn't normalise, add a `.replace()` step there.
- If the platform serves images as JS state (like Amazon), consider a
  whole-HTML scan inside an `if (/platform\./i.test(location.hostname))`
  block — see the existing Amazon block (`#imageBlock_feature_div` scope)
  for the pattern.
- Test by running `content_copy.js` on a real product page and inspecting
  `window.__copiedProduct`.

### Change the rewrite prompt
- `buildRewriteOnlyPrompt` in `background.js` builds the paste-time prompt.
- It reads `rules.titleRules`, `rules.descRules`, `rules.examples` from
  storage. Don't break that contract — the options page writes those keys.
- Don't add the `images` field to the requested JSON shape. The DOM scraper
  handles images; Gemini is text-only at paste time.
- The JSON shape also carries the Salla quality fields (`seoTitle`,
  `seoDescription`, `slug`, `subtitle`, `tags`). `qualityFields` in
  `popup.js` applies Salla's length limits and builds the fallbacks when
  rewrite is off — keep limits there, not in the prompt parser.

### Add a new background message action
- Add a `case '<name>':` to the router in `background.js` (around line 35).
- Always `return true` so the channel stays open for async response.
- Always handle `.catch(e => sendResponse({ error: e.message }))`.
- Caller in `popup.js` should defensively guard against `ai === undefined`
  (happens when the SW is stale and silently drops unknown actions).

---

## Testing

There's no formal test suite. Three live workflows:

1. **DOM scraper smoke test.** Visit any product page from the
   "Live-tested platforms" table in `README.md`. Open DevTools console on
   that page. Run:
   ```js
   await fetch(chrome.runtime.getURL('content_copy.js')).then(r => r.text()).then(s => new Function(s)());
   console.log(window.__copiedProduct);
   ```
   Expect: clean title, ≥ 1 image URL, non-empty description.

2. **Rewrite quality test.** Save the active store's rules + examples in
   Options. Copy a product, paste with rewrite toggle on. Verify in Salla
   form that the output matches the configured rules — for example, with
   the worked Khaleeji-Arabic example in `README.md`: title is
   `<brand-ar> - <type+spec> - <color>`, description has bold-title repeat
   → marketing intro → bullet list under "المميزات الرئيسية:" → optional
   spec list → closing paragraph under "ليش ممكن تشتريه؟", uses Khaleeji
   dialect markers.

3. **Image normalisation visual test.** After paste, download the WebP
   files Salla received. Cover image should be 1000×1000, white bg, product
   centred with ~150 px margin all around (15% of 1000). Gallery images
   should match the source dimensions (capped at 2000 px longest side).

For `node --check` syntax verification:
```bash
for f in background.js content_copy.js popup.js options.js paste_salla.js default_rules.js; do
  node --check "$f" && echo "✓ $f"
done
```

---

## Where things tend to break (symptom → cause → fix)

| Symptom | Cause | Fix |
|---|---|---|
| Paste fails with `Cannot read properties of undefined (reading 'title')` | Stale SW that doesn't know `aiRewrite` | Reload extension card; if no fix, toggle off/on at chrome://extensions |
| Build stamp in SW console shows wrong version after a code change | Chrome's MV3 service worker holding an old copy | Click the 🔄 reload icon on the extension card; if still stale, click "Inspect views: service worker" then click 🔄 in that DevTools window |
| Cover image too tiny / lots of whitespace | `paddingPct` set too high | Lower `IMAGE_NORMALIZE_DEFAULTS.paddingPct` in `background.js` |
| Gallery images sideways | EXIF orientation flag not honoured (regression of 5.4.9 fix) | Ensure `imageOrientation: 'from-image'` is in `createImageBitmap` options inside `reencodeAsWebP` |
| Image #2 is the same as image #1 | DOM scraper emitted same URL from two sources (e.g., `#landingImage` and `og:image`) | Ensure `urls = [...new Set(urls)]` is at the start of `fetchImagesBatched` |
| Amazon: only 1 image extracted | Stale build OR amazon.sa using a layout variant the `#imageBlock` selector list misses | Verify build stamp; otherwise add the missing container ID to the fallback chain in the Amazon extraction block of `content_copy.js` |
| `Gemini لم يُرجع JSON صالحاً` | Model returned an unusual shape `parseGeminiJson` couldn't recover | Check the SW console — `parseGeminiJson` logs the raw response (first 800 chars) for diagnosis. Add a strategy if needed. |

---

## Extending the tool — common vibe-coder builds

The primary user is a **vibe coder**: technical literacy (terminal, git,
Claude Code), but doesn't read or write JavaScript directly. They fork the
repo and ask Claude to build new features on top. **You're the one writing
the diff; they're directing the build.**

Below is a map of the common extensions they'll ask for, with the file +
constant + function each touches. Use this when a vibe coder says "add
X" — don't ask "where does that go?", just go there.

### Add support for a new e-commerce site
- **Selectors:** `content_copy.js` → `TITLE_SELECTORS`,
  `DESCRIPTION_SELECTORS`, `GALLERY_SELECTORS` (top of the file). Add
  selectors that match the new site's HTML.
- **Lazy-load attrs:** `LAZY_ATTRS` if the site uses unusual `data-*`
  attributes for image URLs.
- **Site-specific JS scan:** if image data lives in `<script>` tags or
  HTML attributes (like Amazon), wrap a regex pass inside
  `if (/<host-pattern>/.test(location.hostname))`. Look at the Amazon
  block (around line 530) for the pattern.
- **Dedup canonicalisation:** if the site serves the same image at
  multiple hosts/sizes, extend `computeImageBase` with a host
  normalisation rule and a size-suffix strip.
- **Test:** open a product page, run the scraper, check
  `window.__copiedProduct` has clean title + images + description.

### Swap the AI model (e.g. Gemini → Claude / OpenAI / local)
- **Constants:** `GEMINI_MODEL` in **both** `background.js` AND
  `options.js`. The comment above each marks them as paired. Both must
  change.
- **Endpoint URL:** `GEMINI_ENDPOINT` in `background.js` (and the same
  pattern for `options.js`'s test endpoint).
- **Auth header:** currently `x-goog-api-key`. For Anthropic that's
  `x-api-key` + `anthropic-version`. For OpenAI, `Authorization: Bearer
  …`.
- **Generation config:** Gemini-specific `thinkingConfig` and
  `responseMimeType` need replacing with the equivalent on the new
  provider. For Claude that's `system: "Output a single JSON object,
  nothing else"` + temperature; for OpenAI it's
  `response_format: { type: "json_object" }`.
- **JSON parsing:** `parseGeminiJson` is tolerant by design (3-strategy
  fallback). Keep it; it works for any provider's quirks.
- **Test endpoint** in `options.js` `btnTest` handler — must hit the
  same provider so the "Test Key" button actually validates.

### Reshape the brand image template
- All knobs: `IMAGE_NORMALIZE_DEFAULTS` at the top of `background.js`.
  `size`, `paddingPct`, `bg`, `format`, `quality`, `bgThreshold`,
  `alphaThreshold`. Tweak in place.
- Gallery dim cap: `REENCODE_MAX_DIM` constant near `reencodeAsWebP`.
- Cover-only vs all-images: `fetchImagesBatched` normalises only the cover
  (first photo that downloads); pass `normalize` to the batch call too to
  apply it to all.

### Tune the rewrite prompt or rules
- **Prompt scaffolding:** `buildRewriteOnlyPrompt` in `background.js`.
  This is what gets sent to Gemini at paste time.
- **Saved rules:** `chrome.storage.local.rewriteRules` —
  `{ enabled, titleRules, descRules, examples }`. The Options page
  writes these; popup reads them.
- **Voice / tone changes:** ask the user to update the rules text in
  Options, not the code. The prompt scaffolding stays generic. To change
  the rules everyone gets by default, edit `default_rules.js`.

### Add a new popup feature
- **UI:** `popup.html` — add the markup. Match the existing card pattern.
- **Wiring:** `popup.js` — read the new element, attach a listener.
- **Persistence:** `chrome.storage.local.settings.<your-key>` for
  remembered values.
- **Background work:** if the feature needs SW-side processing, add a
  new `case 'yourAction':` to the message router in `background.js`,
  paired with a `chrome.runtime.sendMessage({ action: 'yourAction', ... })`
  call from the popup.

### Add a new option toggle / setting
- `options.html` — add the input element.
- `options.js` — add the DOM ref at the top, read it in `init()`, write
  it in `btnSaveSettings`'s click handler under
  `chrome.storage.local.settings`.
- Read it from `popup.js` or `background.js` where the behaviour gates.

### Add CSV / bulk import
- New popup tab or modal in `popup.html`.
- Parse client-side in `popup.js` — Papaparse or a hand-rolled CSV
  reader. Store the URL list in `chrome.storage.local.bulkQueue`.
- Loop in `popup.js`: for each URL, programmatically navigate the
  active tab → wait for load → run `extractWithDOM` → save → continue.
  `chrome.tabs.update({ url })` + `chrome.tabs.onUpdated` for the wait.

### Add a destination other than Salla (Shopify Admin API, WooCommerce REST, etc.)
- New file `paste_<destination>.js` — same shape as `paste_salla.js`,
  selector-driven for that platform's admin UI. OR a server-side push
  via the destination's API.
- `popup.js`: replace the hardcoded `isSallaTab` guard with a
  pluggable destination resolver. Add a destination dropdown to the
  popup.
- Manifest: `host_permissions` already covers `<all_urls>`, no change
  needed unless you want to scope down.

---

## End-user playbook — when the user says X, do Y

This repo's primary users are **non-technical store owners** who'll paste
the GitHub URL into Claude.ai (web app) or open the cloned folder with
Claude Code. Either way, treat them as someone who's never seen a
Chrome `chrome://extensions` page, never used the dev console, and
doesn't speak in jargon. Ask one question at a time. Wait for confirmation
before moving on. Don't dump walls of code at them.

When they say something like the left column, do the thing in the right
column. (Slash commands listed are project-level — they live in
`.claude/commands/` and Claude Code auto-discovers them. The Claude.ai
web app doesn't run slash commands; for those users, do the procedure
described in the slash command's body manually.)

| User says (paraphrased) | What to do |
|---|---|
| "Build &lt;feature&gt;" / "Add &lt;capability&gt;" / "Extend it to do X" | Run **`/extend &lt;feature&gt;`** (Claude Code) or follow `.claude/commands/extend.md` (Claude.ai). **Plan-first** flow: restate scope, get approval, read existing code, plan file-by-file changes, implement small, run `npm run check`, bump version, update CHANGELOG, ship via PR. Reference § "Extending the tool" above for the file/line pointers. |
| "Make this work for my store at &lt;url&gt;" / "Configure rules for my brand" / "Write the rewrite rules for my products" | Run **`/configure-store &lt;url&gt;`** (Claude Code) or follow `.claude/commands/configure-store.md` (Claude.ai). Visit the URL with a browser tool, sample 3-5 products, derive title + description rules, generate 2-3 examples in their actual voice, give them paste-ready blocks. |
| "Set me up" / "Help me install this" / "I just downloaded this, now what?" | Run **`/setup`** (Claude Code) or follow `.claude/commands/setup.md` step-by-step (Claude.ai). 6 steps, ask for confirmation between each. |
| "Test it on this product: &lt;url&gt;" / "Try this product to make sure it works" | Run **`/test-on &lt;url&gt;`** (Claude Code) or `.claude/commands/test-on.md` (Claude.ai). 6-step manual smoke test through Copy + Paste. |
| "Something's wrong" / "It doesn't work" / "I'm getting an error" | Run **`/troubleshoot &lt;symptom&gt;`** (Claude Code) or `.claude/commands/troubleshoot.md`. Triage: check version is current → match symptom to the known list → request diagnostics if no match. |
| "Ship this" / "Push a new version" / "Cut a release" | Run **`/release &lt;patch\|minor\|major&gt;`** (Claude Code — side effects). Bump version in three places, update CHANGELOG, run `npm run check`, commit, push, PR, wait for CI green, merge. |
| "Show me what's new" / "What changed lately?" | Read `CHANGELOG.md` and summarise the latest 1-2 entries. |
| "How does X work in this codebase?" | Read `CLAUDE.md` § "File map" + § "Invariants" + § "Extending the tool". Summarise the relevant section. Don't dump the whole source file at them. |

### Critical phrasing rules
1. **Vibe coders are technical, not programmers.** They know what a
   terminal, a git remote, and a PR are. They do NOT read JavaScript or
   debug stack traces. So: skip the "open Chrome and type
   `chrome://extensions` in the address bar" hand-holding for setup
   steps they've done a hundred times. DO explain what's happening when
   you edit code on their behalf — but at the level of "I'm changing
   the cover-image padding from 15% to 8% in `IMAGE_NORMALIZE_DEFAULTS`",
   not at the level of "I'm changing the value of property `paddingPct`
   on the const object frozen at line 38".
2. **Plan before you build.** When the request is "add X feature", show
   the file-by-file plan FIRST. Wait for approval. Then write the diff.
   Don't surprise them with a 500-line PR.
3. **One question at a time** when blocking on user input.
4. **Always confirm before destructive actions** that go past local
   files: pushing, opening PRs, merging, removing the extension,
   editing their saved options.
5. **Show them what success looks like** for each verification step.
   Describe the expected outcome.
6. **Tell them what NOT to share with you.** Their Gemini API key in
   particular. They paste it into the extension, never into chat.

---

## Forced GitHub interaction rules

These are the rules **the user expects Claude Code to follow without being
asked.** Branch protection on `main` enforces them at the GitHub level, but
following them locally avoids surprise rejections.

### Branching
1. **Never push directly to `main`.** Always go through `staging` + a PR.
   The flow used in this repo's history:
   ```
   git push origin <local-branch>:staging
   gh pr create --base main --head staging --title "..." --body "..."
   gh pr merge <PR#> --merge --delete-branch=false
   ```
2. **Never `--force` push to `main` or `staging`.** Both are shared.
3. **Never amend or rebase commits already pushed to a shared branch.**

### Pre-merge — every PR must
1. Pass `npm run check` locally before pushing (`syntax` + `lint` +
   `check:versions`). The CI runs the same battery on GitHub.
2. Pass all 4 CI jobs (`syntax`, `lint`, `versions`, `manifest`).
3. Bump the version in three places (`manifest.json`, `background.js`
   build stamp, `content_copy.js` build stamp) — the `versions` CI job
   fails the PR otherwise.
4. Add a `CHANGELOG.md` entry under the new version.
5. Use the PR template at `.github/PULL_REQUEST_TEMPLATE.md` (auto-populated).

### Commit messages
- Use [Conventional Commits](https://www.conventionalcommits.org/) prefix
  (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`, `test:`, `perf:`).
- First line < 72 chars, present tense, no trailing period.
- Body explains the *why*, not the *what* (the diff already tells you what).
- Co-authorship trailer for AI assistance:
  `Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>`

### Branch naming
| Prefix | Use |
|---|---|
| `feat/<thing>` | new feature |
| `fix/<thing>` | bug fix |
| `docs/<thing>` | docs only |
| `chore/<thing>` | dependency / repo plumbing |
| `refactor/<thing>` | code shape change, no behaviour change |

### When the user says "push to GitHub"
The expected sequence — you've followed this multiple times in this repo's
history, do it again unless asked otherwise:
1. `git status` to see what changed
2. Stage explicit paths (never `git add .` or `git add -A` — risks
   committing the user's API key or other secrets)
3. Commit with a Conventional Commits message + the Claude trailer
4. `git push origin main:staging` (push the local main to the remote
   staging branch — assumes you've been editing on `main` locally; if not,
   adjust accordingly)
5. `gh pr create --base main --head staging --title ... --body ...` with a
   well-written PR description that follows `.github/PULL_REQUEST_TEMPLATE.md`
6. `gh pr merge <PR#> --merge --delete-branch=false` (keep the staging
   branch around for the next round)
7. Tell the user the PR URL and the new merge-commit SHA on `main`

### Sensitive material — never commit


- The user's Gemini API key (`AIza...`). It's stored at runtime in
  `chrome.storage.local.geminiKey` and only sent over the wire as the
  `x-goog-api-key` header. **Never hardcode it. Never log it. Never put it
  in tests, prompts, or commit messages.**
- The Pilot Hub team key (`PILOT_KEY`). It lives in `/Users/pilot/pilot/.env`
  on the iMac and in `.env.hub` on the admin's Mac (git-ignored via `.env.*`).
  Same rules as the Gemini key.
- `.claude/` directory holds Claude Code's per-machine worktree state.
  Already in `.gitignore`. Never `git add` it.

---

## Tone for code comments

This codebase has thoughtful inline comments that explain the WHY of
non-obvious code (Stencil descriptor walks, JSON-LD edge cases, etc.).
**Match this tone when adding code.** Don't add `// add 1 to x` — add
comments only when a future reader would otherwise be confused. Lead with
the question the comment answers ("Why a separate function from X?"),
then answer it. See `paste_salla.js` and `background.js` for the standard.
