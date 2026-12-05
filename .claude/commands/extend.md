---
description: Plan and implement a new feature on the user's fork. Use when the user wants to ADD capability — not configure or troubleshoot. Examples: bulk import, new e-commerce site, swap AI model, new image-template variant.
argument-hint: "<describe-the-feature>"
---

The user wants to extend the tool: **$ARGUMENTS**

You're collaborating with a vibe coder — they direct the build, you write
the diff. Don't surprise them with a 500-line PR. **Plan first, get
approval, implement small, verify each step.**

---

## 1. Restate + scope

Before any code: tell them in one paragraph what you understood, what
you'd build, and what you'd NOT build. Surface the smallest version
that would prove out the idea. Ask:

> "Here's what I'd do: ... I'd skip ... for now (you can ask for it
> next). Sound right? Anything to adjust before I start?"

Wait for them to confirm or redirect.

## 2. Read the relevant existing code

Before writing any new code, **read** the files you're about to touch.
Use `CLAUDE.md` § "File map" + § "Invariants" + § "Where things tend to
break" to understand the patterns:

- Adding a site to the scraper? → `content_copy.js` `TITLE_SELECTORS`,
  `DESCRIPTION_SELECTORS`, `GALLERY_SELECTORS`, `LAZY_ATTRS`, the
  Amazon-specific block (lines around 530-580). Match the existing
  pattern — selectors first, then site-specific HTML scan if needed.
- Changing the AI model? → `GEMINI_MODEL` constant in `background.js`
  AND `options.js` (must stay in sync — there's a comment marking
  this). The generation config requires `responseMimeType:
  'application/json'` + `thinkingConfig.thinkingBudget: 0` for the
  current Gemini family — verify the new model supports both, OR
  change `parseGeminiJson` to be even more tolerant.
- New image-template variant? → `IMAGE_NORMALIZE_DEFAULTS` at the top of
  `background.js`. The fit logic in `normalizeImageBlob` (height-fit
  with width-clamp fallback) and `reencodeAsWebP` (gallery, dim cap).
- New popup feature? → `popup.html` adds the UI, `popup.js` wires it.
  `chrome.storage.local` for persistence. New background-message
  actions go in the router in `background.js`.
- New options? → `options.html` for UI, `options.js` for save/load,
  storage key under `chrome.storage.local.settings.<your-key>`.

## 3. Plan the changes file by file

Reply with a short numbered plan:

```
Plan for "<feature>":
1. <file>: <what changes>
2. <file>: <what changes>
3. CHANGELOG.md: add an entry for this version
4. Bump version in three places (manifest.json + background.js + content_copy.js)
```

Wait for the user's "go".

## 4. Implement small

- **Read** each file before editing. Don't skip this — `CLAUDE.md`
  invariants are easy to violate by accident, and the version-stamp CI
  job will fail the PR if you forget.
- **One coherent commit per logical change.** If the feature has 3
  components (UI, background logic, options), that's still one feature
  = one commit unless the user asks to split it.
- After each edit, run `node --check <file>` to catch syntax errors
  immediately.
- After all edits, run `npm run check` (syntax + lint + version-stamp
  sync). Fix anything that fails before pushing.

## 5. Update the version + CHANGELOG

- Bump `manifest.json` `version` per the rules in `CLAUDE.md` § Forced
  GitHub interaction rules:
  - `patch` for bug fixes
  - `minor` for new feature surface
  - `major` for breaking architectural change
- Bump the build stamp in BOTH `background.js` AND `content_copy.js` to
  the new version. Update the description in parens to a short
  one-liner about what's new.
- Add a `CHANGELOG.md` entry under the new version with bullet points
  of what shipped.

## 6. Ship via PR

Follow `CLAUDE.md` § "Forced GitHub interaction rules":

```bash
git add <explicit-paths>
git commit -m "<conventional-commits-message>"
git push origin main:staging
gh pr create --base main --head staging --title "..." --body "..."
```

The body should follow `.github/PULL_REQUEST_TEMPLATE.md` — include the
manual test plan you'd run.

Wait for CI green (all 4 checks). Only then:

```bash
gh pr merge <PR#> --merge --delete-branch=false
```

Tell the user: PR URL + new merge commit SHA + reminder to reload the
extension in Chrome.

## 7. Manual smoke test

Tell the user the specific manual test for the feature:
- New site support? → "Open a product page on `<site>` and run Copy.
  Verify `window.__copiedProduct` has a title, ≥ 1 image, and
  non-empty description."
- New popup feature? → "Reload the extension, open the popup, click
  through the new flow, confirm it does X."
- New model? → "Set the API key in Options, click Test Key, confirm
  it returns OK. Then run a Copy + Paste with rewrite ON."

## What to avoid

- **Don't write code without showing the plan first.** Vibe coders want
  to direct the build, not be surprised by it.
- **Don't add features the user didn't ask for** — even if "obviously
  useful". Suggest, don't ship.
- **Don't break invariants in `CLAUDE.md`.** The version-stamp CI job
  will reject the PR; the rest are reviewed in PR.
- **Don't bypass the PR flow.** No direct pushes to `main`. No
  `--force`. No commit-amending after push. Branch protection blocks
  these anyway, but don't fight it.
