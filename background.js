// background.js — Manifest V3 service worker
'use strict';

// Build stamp — bump on every change so we can verify in DevTools that the
// running service worker is the latest, not a leftover from before reload.
console.info('[ProductCopier] background.js build 5.9.1 (real image sizes in logs)');

// Why a side panel instead of a popup? A popup closes the moment the user
// clicks the page, so it can't stay open while they move from the source
// store to Salla, and a long upscale died with it. The side panel stays open
// across tabs. Clicking the toolbar icon opens it; this is set on every
// service-worker start because the behaviour isn't declared in the manifest.
chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true })
  .catch(e => console.warn('[ProductCopier] side panel behaviour:', e.message));

// ── Single source of truth for the Gemini model ──────────────────────────────
// Also referenced in options.js — keep both in sync if you change the model.
//
// Why gemini-3.6-flash? It's a stable release, and stable models get the
// capacity guarantee previews don't. Tested live 2026-12-10 with Pilot's
// exact settings: the full Khaleeji rewrite matched gemini-3-flash-preview
// (the model before it) with no tokens spent on thinking. Newer stable Flash
// models (3.8 Flash, Gemini 4 Hydrogen) can't switch thinking below "low",
// so they'd need a bigger output budget and a fresh test first.
const GEMINI_MODEL    = 'gemini-3.6-flash';
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

// Why a fallback model? Any model can be busy (503 "This model is currently
// experiencing high demand", seen on the preview 2026-12-08) or removed
// (404). After one retry, callGemini moves to this one, the previous main
// model, also tested live with Pilot's prompt. It lives only here —
// options.js tests the key against GEMINI_MODEL, and a valid key works for
// both.
//
// Thinking is off on both, set differently: gemini-3.6-flash takes
// thinkingLevel, and 'minimal' is its lowest (ai.google.dev/gemini-api/docs/
// thinking); the older preview still takes thinkingBudget: 0. Either way no
// output tokens go to hidden reasoning (see invariant 6).
const GEMINI_FALLBACK_MODEL = 'gemini-3-flash-preview';
const GEMINI_MODELS = Object.freeze([
  { id: GEMINI_MODEL, endpoint: GEMINI_ENDPOINT, thinkingConfig: { thinkingLevel: 'minimal' } },
  {
    id            : GEMINI_FALLBACK_MODEL,
    endpoint      : `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_FALLBACK_MODEL}:generateContent`,
    thinkingConfig: { thinkingBudget: 0 },
  },
]);

// ── Tunable limits — one place to change, everywhere benefits ─────────────────
const LIMITS = Object.freeze({
  productImageBytes : 8_000_000,  // 8 MB max per product image
  descImageBytes    : 5_000_000,  // 5 MB max per description-embedded image
  imgFetchMs        : 10_000,     // 10 s timeout per product image
  descFetchMs       :  8_000,     //  8 s timeout per description image
  aiFetchMs         : 20_000,     // 20 s timeout for Gemini API call
  aiPromptChars     : 12_000,     // chars of HTML sent to Gemini
  maxProductImages  :  8,         // cap on images returned by AI
  imgBatchSize      :  3,         // parallel product-image fetches
  descBatchSize     :  2,         // parallel description-image fetches
});

// ── Image normalisation defaults (matches a typical Salla store brand style) ──────
// Square white-background canvas, product auto-cropped to its bounding box,
// height-fit into the canvas with a uniform 10% margin on each side. Combined
// with the height-fit scaling below, this gives every product a shared
// top/bottom baseline (matching the alignment most Salla listings expect)
// while still letting the product fill ~80% of the canvas — much like a
// typical Salla product photo. The 3×3 alignment grid in the brand
// template is for rule-of-thirds *visual* alignment of the product's
// features, not a hard cage that the product must sit inside.
//
// Output is encoded as WebP, which compresses ~30% smaller than equivalent
// JPEG at the same visual quality, and supports transparency cleanly.
const IMAGE_NORMALIZE_DEFAULTS = Object.freeze({
  size         : 1000,             // output square edge length in px
  paddingPct   : 15,               // % margin on each side
                                   // (~70% product fill of the canvas)
  bg           : '#ffffff',        // background colour for the padded canvas
  format       : 'image/webp',     // output mime type — also drives extension
  quality      : 0.92,             // 0..1 — webp quality, 0.92 ≈ visually lossless
  bgThreshold  : 240,              // RGB ≥ this counts as "background" white
  alphaThreshold: 30,              // alpha < this counts as transparent (drop)
});

// ── Upscaling via the Pilot Hub (Upscayl on the iMac) ─────────────────────────
// Optional, chosen per paste in the popup: the user ticks which photos to
// upscale. Each picked photo is sent to the hub, which always runs Upscayl at
// 4× and then shrinks the result to the size we ask for (scale × the
// photo's longest side, capped by the "max size after upscaling" setting).
// The result then goes through exactly the same cover normalisation / gallery
// re-encode as any other image — upscaling only changes what those steps
// start from. Hub address + team key: chrome.storage.local.hub ({ url, key }).
const UPSCALE = Object.freeze({
  defaultHubUrl : 'https://pilot.ranin.dpdns.org',
  // The hub refuses bigger inputs so one job stays inside Cloudflare's 100 s
  // limit; checking here too saves uploading an image that would bounce.
  maxInput      : { fast: 1600, best: 1200 },
  // Fallbacks when the popup didn't send a value (keep in sync with
  // UPSCALE_DEFAULTS in popup.js and options.js).
  scale         : 4,
  maxOutput     : 1600,
  // Skip a photo whose target is less than this much bigger than it already
  // is: a 1500 px photo "upscaled" to 1600 px costs a hub round-trip and a
  // bigger file for no visible gain.
  minGain       : 1.2,
  timeoutMs     : 100_000,
});

// ── File-size budget ──────────────────────────────────────────────────────────
// Every photo we hand to Salla (cover and gallery, upscaled or not) is a WebP
// that should stay under settings.maxImageKB. Why step the quality down
// instead of shrinking the photo? Resizing would break invariant #3 for
// gallery shots; WebP at 0.80 still looks clean on product photos. The floor
// (last step) stops it from going blocky: a photo still over budget there is
// kept at the floor quality rather than degraded further.
const SIZE_BUDGET = Object.freeze({
  defaultKB    : 300,                          // keep in sync with options.js
  qualitySteps : [IMAGE_NORMALIZE_DEFAULTS.quality, 0.85, 0.8, 0.75, 0.7],
});

// ── Message router ─────────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg.action) {
    case 'fetchImages':
      // msg.normalize is forwarded from settings.normalizeImages (default true).
      // Set to false to bypass normalisation and ship the original bytes.
      // msg.upscale is { quality, scale, maxOutput, picks: [urls] } or null.
      // msg.maxKB is the per-photo file-size budget (0 = no limit).
      {
        const stop = keepAlive();
        fetchImagesBatched(msg.urls, msg.normalize !== false, msg.upscale ?? null, msg.maxKB ?? SIZE_BUDGET.defaultKB)
          .then(sendResponse)
          .catch(() => sendResponse([]))
          .finally(stop);
      }
      return true;   // keep port open for async response

    case 'aiExtract':
      // Legacy — retained so an older popup version can still talk to a
      // newer service worker during a partial reload. New code uses aiRewrite.
      aiExtractGemini(msg.html, msg.url, msg.apiKey, msg.rewriteRules)
        .then(sendResponse)
        .catch(e => sendResponse({ error: e.message }));
      return true;

    case 'aiRewrite':
      {
        const stop = keepAlive();
        aiRewriteGemini(msg.title, msg.description, msg.sourceUrl, msg.apiKey, msg.rewriteRules, msg.imageCount)
          .then(sendResponse)
          .catch(e => sendResponse({ error: e.message }))
          .finally(stop);
      }
      return true;

    case 'fetchDescriptionImages':
      embedDescImages(msg.html)
        .then(sendResponse)
        .catch(() => sendResponse({ html: msg.html }));
      return true;
  }
  return false;  // synchronous — no response needed
});

// ── Keep the service worker alive during long jobs ───────────────────────────
// Why? Chrome stops an idle MV3 service worker after ~30 s, and waiting on a
// fetch doesn't count as activity. Upscaling runs photo by photo on the iMac
// (up to ~100 s each) and Gemini can retry across two models, so the worker
// could be stopped mid-job — the popup's sendMessage then rejects and the
// whole paste aborts, text included. Any extension API call resets the idle
// timer, so ping a cheap one every 20 s until the job settles.
function keepAlive() {
  const id = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20_000);
  return () => clearInterval(id);
}

// ── Shared fetch helper ───────────────────────────────────────────────────────
// Previously: fetchOne() and the inner closure of embedDescImages() each had
// their own fetch → resp.ok check → blob → size check → FileReader pipeline.
// Now there is exactly ONE place that does this.
//
// Returns { base64: string, mimeType: string, blob: Blob } or null on any failure.
async function fetchAsBase64(url, maxBytes, timeoutMs) {
  const abs = url.startsWith('//') ? `https:${url}` : url;
  try {
    const resp = await fetch(abs, {
      method      : 'GET',
      credentials : 'omit',
      cache       : 'force-cache',
      headers     : { Accept: 'image/*,*/*;q=0.8' },
      signal      : AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    if (!blob?.size || blob.size > maxBytes) return null;
    const mimeType = blob.type || guessMime(abs);
    return { base64: await blobToBase64(blob), mimeType, blob };
  } catch { return null; }
}

// ── Image normalisation (auto-crop + pad to square + WebP) ───────────────────
// Why? The merchant uploads to Salla need a consistent visual style — square
// canvas, white background, product centred with a uniform margin, in the same
// modern format. Customer-facing CDN images from Amazon/eBay/AliExpress vary
// wildly in aspect ratio, padding, and format (JPG/PNG/etc.). This function
// normalises any input image to match the brand defaults configured below.
//
// Algorithm:
//   1. createImageBitmap(blob) — Chrome's fast image decoder, works in SW
//   2. Draw to an OffscreenCanvas at native size and read pixel data
//   3. Find the product's bounding box by ignoring near-white & transparent
//      pixels (sample every 4 px for speed; ~16x faster, still pixel-accurate
//      to within 4 px which is invisible at 1000 px output)
//   4. Compute a target box on a `size×size` canvas with `paddingPct` margin
//   5. Draw the cropped region scaled to fit, centred, on a white background
//   6. Encode as WebP via convertToBlob (better compression than JPEG, lossy
//      enough at q=0.92 to be visually lossless for product photos)
//
// Returns a NEW { base64, mimeType, blob } — original blob is discarded.
// On any failure (decode, OOM, no pixels found) returns the original input.
async function normalizeImageBlob(input, opts = {}, label = '') {
  const o = { ...IMAGE_NORMALIZE_DEFAULTS, ...opts };
  const start = Date.now();
  try {
    if (!input?.blob) return input;
    const inputBytes = input.blob.size;
    const bitmap = await createImageBitmap(input.blob);

    // ── Pass 1: read pixels of the source to find the product bounding box ──
    const src = new OffscreenCanvas(bitmap.width, bitmap.height);
    const sctx = src.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(bitmap, 0, 0);
    const px = sctx.getImageData(0, 0, src.width, src.height).data;

    let minX = src.width, minY = src.height, maxX = 0, maxY = 0;
    let found = false;
    const isBg = (r, g, b, a) =>
      a < o.alphaThreshold ||
      (r >= o.bgThreshold && g >= o.bgThreshold && b >= o.bgThreshold);
    // Sample every 4th pixel — 16x faster than full scan, accuracy ~4 px
    for (let y = 0; y < src.height; y += 4) {
      for (let x = 0; x < src.width; x += 4) {
        const i = (y * src.width + x) * 4;
        if (!isBg(px[i], px[i + 1], px[i + 2], px[i + 3])) {
          if (x < minX) minX = x; if (y < minY) minY = y;
          if (x > maxX) maxX = x; if (y > maxY) maxY = y;
          found = true;
        }
      }
    }
    // If the whole image is "background" (transparent / pure white) just use
    // the full canvas as the product. Avoids divide-by-zero downstream.
    if (!found || maxX <= minX || maxY <= minY) {
      minX = 0; minY = 0; maxX = src.width - 1; maxY = src.height - 1;
    }
    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;

    // ── Pass 2: render onto a white square canvas with uniform padding ──────
    const out = new OffscreenCanvas(o.size, o.size);
    const octx = out.getContext('2d');
    octx.fillStyle = o.bg;
    octx.fillRect(0, 0, o.size, o.size);

    // Available area after applying the padding margin
    const inner = o.size * (1 - 2 * o.paddingPct / 100);
    // Height-prefer scaling so every normalised image has the SAME vertical
    // extent — which makes them line up on shared top + bottom baselines in
    // a typical Salla listing grid. Wide products (>1:1 aspect) fall back to
    // width-fit so they don't overflow the canvas; this only affects edge
    // cases like sound bars / monitors / car-grilles, while the common
    // square / portrait product case stays height-normalised.
    let scale = inner / cropH;                  // step 1: fit by height
    if (cropW * scale > inner) scale = inner / cropW; // step 2: clamp if too wide
    const drawW = cropW * scale;
    const drawH = cropH * scale;
    const dx = (o.size - drawW) / 2;
    const dy = (o.size - drawH) / 2;
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(bitmap, minX, minY, cropW, cropH, dx, dy, drawW, drawH);
    // Read the size before close(): a closed bitmap reports 0×0, which made
    // the diagnostic log below useless.
    const srcSize = `${bitmap.width}×${bitmap.height}`;
    bitmap.close?.();

    // ── Encode and return ──
    const { blob: newBlob, quality } = await encodeWithinBudget(out, o.format, o.maxKB);
    const ms = Date.now() - start;
    const inKB  = (inputBytes / 1024) | 0;
    const outKB = (newBlob.size / 1024) | 0;
    const fitMode = scale === inner / cropH ? 'height-fit' : 'width-clamped';
    console.info(
      `[ProductCopier] 🎨 normalised ${label || 'image'}: ` +
      `${srcSize} ${input.mimeType.replace('image/','')} (${inKB} KB) → ` +
      `${o.size}×${o.size} ${o.format.replace('image/','')} (${outKB} KB, q${quality}), ` +
      `crop ${cropW}×${cropH}, draw ${drawW|0}×${drawH|0} (${fitMode}), found=${found}, ${ms}ms`
    );
    return {
      base64   : await blobToBase64(newBlob),
      mimeType : o.format,
      blob     : newBlob,
    };
  } catch (e) {
    console.warn(`[ProductCopier] ⚠️ normalise failed for ${label || 'image'} (using original):`, e?.message);
    return input;
  }
}

// ── Product image batch fetch ─────────────────────────────────────────────────
// `normalize` controls whether the FIRST image goes through normalizeImageBlob
// (auto-crop → pad to square → WebP). Only the first image is normalised
// because Salla shows it as the product card thumbnail — that's where the
// brand-style framing matters most. Subsequent gallery images keep their
// original size, format, and framing so detail / context shots aren't
// destructively recropped.
async function fetchImagesBatched(urls, normalize = true, upscale = null, maxKB = SIZE_BUDGET.defaultKB) {
  if (!urls?.length) return [];
  // Resolve the hub once per paste. No saved key means no upscaling, silently —
  // the popup already greys the switch out in that case. Picks are matched by
  // URL, not index, so the dedup below can't shift them onto another photo.
  const hub = upscale?.picks?.length ? await getHub() : null;
  const up  = hub ? { ...upscale, picks: new Set(upscale.picks), hub } : null;
  // Dedup exact-URL duplicates BEFORE fetching. The DOM scraper's per-source
  // dedup (computeImageBase) handles size-variant URLs, but identical URLs
  // can still slip through when the same image appears as e.g. <#landingImage>
  // AND og:image AND a script-block reference. Without this guard the cover
  // image's source URL would also become image #2 (raw, un-normalised).
  const before = urls.length;
  urls = [...new Set(urls)];
  if (urls.length < before) {
    console.info(`[ProductCopier] 🧹 deduped ${before - urls.length} duplicate URL(s) before fetch`);
  }
  const start = Date.now();
  console.info(
    `[ProductCopier] 📥 fetching ${urls.length} image(s), normalize-first=${normalize}, ` +
    `upscale=${up ? `${up.picks.size} picked, ${up.quality}, ${up.scale}× ≤ ${up.maxOutput}px` : 'off'}, ` +
    `budget=${maxKB ? `${maxKB} KB` : 'none'}`
  );
  const out = [];
  // Only the cover (first slot in Salla) gets the full template. Why find it
  // first instead of normalising URL #0 in the batch? When photo #1 failed to
  // download, no photo got the template and a raw gallery shot became the
  // cover. So walk the list until one downloads, make that the cover, and
  // skip the ones that already failed.
  const rest = urls.map((url, idx) => ({ url, idx }));
  if (normalize) {
    while (rest.length) {
      const { url, idx } = rest.shift();
      const cover = await fetchProductImage(url, idx, true, up, maxKB).catch(() => null);
      if (cover) { out.push(cover); break; }
    }
  }
  for (let i = 0; i < rest.length; i += LIMITS.imgBatchSize) {
    const batch   = rest.slice(i, i + LIMITS.imgBatchSize);
    const settled = await Promise.allSettled(
      batch.map(({ url, idx }) => fetchProductImage(url, idx, false, up, maxKB))
    );
    settled.forEach(r => { if (r.status === 'fulfilled' && r.value) out.push(r.value); });
  }
  const ms = Date.now() - start;
  // Summary log so the user can confirm at a glance: how many succeeded,
  // what total bytes are being shipped, and what format they're in.
  const totalKB = out.reduce((s, im) => s + Math.ceil((im.base64?.length ?? 0) * 0.75 / 1024), 0);
  const formats = [...new Set(out.map(im => im.mimeType.replace('image/','')))].join('+');
  console.info(
    `[ProductCopier] ✅ batch done: ${out.length}/${urls.length} ok, ` +
    `~${totalKB} KB total, format=${formats || '–'}, ${ms}ms`
  );
  return out;
}

async function fetchProductImage(url, idx, normalize = true, up = null, maxKB = SIZE_BUDGET.defaultKB) {
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) return null;
  let result = await fetchAsBase64(url, LIMITS.productImageBytes, LIMITS.imgFetchMs);
  if (!result) {
    console.warn(`[ProductCopier] ⚠️ fetch failed for image #${idx + 1}: ${url}`);
    return null;
  }
  // Upscale BEFORE normalising, so the cover template and the gallery
  // re-encode both work from the sharper pixels.
  let upscaled = false, upscaleError;
  if (up?.picks.has(url)) ({ result, upscaled, upscaleError } = await maybeUpscale(result, up, `image #${idx + 1}`));
  if (normalize) {
    // Cover image — full brand normalisation: auto-crop → centre on a white
    // 1000×1000 square with 15% margin → encode as WebP.
    result = await normalizeImageBlob(result, { maxKB }, `image #${idx + 1}`);
  } else {
    // Gallery images — keep the original dimensions and framing (so detail
    // shots / infographics / lifestyle photos aren't destructively cropped),
    // but still re-encode as WebP for consistent format + smaller payload.
    result = await reencodeAsWebP(result, `image #${idx + 1}`, maxKB);
  }
  const ext = mimeToExt(result.mimeType);
  // Drop the temp Blob from the returned object so we don't ship it across
  // the message boundary (Blobs aren't structured-cloneable to popup pages).
  return {
    base64     : result.base64,
    mimeType   : result.mimeType,
    filename   : `product-${idx + 1}.${ext}`,
    originalUrl: url,
    upscaled,
    upscaleError,
  };
}

// ── Pilot Hub client ──────────────────────────────────────────────────────────
async function getHub() {
  const { hub } = await chrome.storage.local.get(['hub']);
  if (!hub?.key) return null;
  return { url: (hub.url || UPSCALE.defaultHubUrl).replace(/\/+$/, ''), key: hub.key };
}

// Why a chain instead of letting the 3-wide fetch batch hit the hub in
// parallel? The hub runs one Upscayl job at a time anyway, and a request
// queued behind two others can blow past Cloudflare's 100 s cut-off while it
// waits. Sending them one by one keeps every request's clock to its own job.
let hubChain = Promise.resolve();
function viaHub(job) {
  const run = hubChain.then(job);
  hubChain = run.catch(() => {});
  return run;
}

// Returns { result, upscaled, upscaleError }. Never throws: any problem keeps
// the original image so a paste can't fail because the iMac is offline.
async function maybeUpscale(input, up, label) {
  const keep = (upscaleError) => ({ result: input, upscaled: false, upscaleError });
  if (/svg|gif/i.test(input.mimeType)) return keep();

  let w, h;
  try {
    const bm = await createImageBitmap(input.blob);
    w = bm.width; h = bm.height;
    bm.close?.();
  } catch { return keep(); }

  // Target size: scale × the longest side, never above the user's cap or the
  // gallery re-encode cap (anything bigger would just be shrunk again).
  const longest = Math.max(w, h);
  const scale   = [2, 3, 4].includes(up.scale) ? up.scale : UPSCALE.scale;
  const target  = Math.round(Math.min(scale * longest, up.maxOutput || UPSCALE.maxOutput, REENCODE_MAX_DIM));
  if (longest > UPSCALE.maxInput[up.quality] || target < longest * UPSCALE.minGain) {
    console.info(`[ProductCopier] ⬆️ ${label} is ${w}×${h} — big enough for a ${target}px target, not upscaling`);
    return keep();
  }

  try {
    return await viaHub(async () => {
      const start = Date.now();
      const resp = await fetch(
        `${up.hub.url}/v1/upscale?quality=${up.quality}&maxDim=${target}`,
        {
          method      : 'POST',
          credentials : 'omit',
          cache       : 'no-store',
          headers     : { 'x-pilot-key': up.hub.key, 'Content-Type': input.mimeType || 'application/octet-stream' },
          body        : input.blob,
          signal      : AbortSignal.timeout(UPSCALE.timeoutMs),
        }
      );
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        // 422 = the hub thinks it's already big enough; not an error worth showing.
        if (resp.status === 422) return keep();
        throw new Error(err.error ?? `Pilot Hub HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      console.info(
        `[ProductCopier] ⬆️ upscaled ${label}: ${w}×${h} → ${resp.headers.get('X-Pilot-To') ?? '?'} ` +
        `(${up.quality}, ${scale}×, target ${target}px, ${(blob.size / 1024) | 0} KB) in ${((Date.now() - start) / 1000).toFixed(1)}s`
      );
      return {
        result   : { base64: await blobToBase64(blob), mimeType: blob.type || 'image/jpeg', blob },
        upscaled : true,
      };
    });
  } catch (e) {
    const reason = e?.name === 'TimeoutError' ? 'انتهت المهلة' : (e?.message || 'خطأ غير معروف');
    console.warn(`[ProductCopier] ⚠️ upscale failed for ${label} (using original):`, reason);
    return keep(reason);
  }
}

// ── WebP-only re-encode (no crop, no resize, except a safety dimension cap) ──
// Used for gallery images 2..N where we want a uniform output format but
// must preserve the original framing.
//
// Three things kept us from a clean encode in the first cut:
//   1. EXIF orientation — JPEGs from phones often carry a rotation flag.
//      We pass `imageOrientation: 'from-image'` so the bitmap is upright in
//      memory and the canvas writes it that way (otherwise it'd come out
//      sideways and look "distorted").
//   2. Premultiplied alpha — the default sometimes muddies edges of PNG-
//      with-transparency. Setting it to 'none' preserves edges crisply.
//   3. Huge source images — some CDNs return 4000×6000 raw photos. An
//      OffscreenCanvas that big can fail silently or burn memory. We cap
//      the longest side at 2000 px while preserving aspect ratio.
const REENCODE_MAX_DIM = 2000;
async function reencodeAsWebP(input, label = '', maxKB = SIZE_BUDGET.defaultKB) {
  if (!input?.blob) return input;
  // An existing WebP is passed through untouched unless it's over the budget —
  // re-encoding it would only add a second round of compression.
  if (input.mimeType === 'image/webp' && (!maxKB || input.blob.size <= maxKB * 1024)) {
    console.info(
      `[ProductCopier] 📷 ${label || 'image'} already webp, ` +
      `${(input.blob.size / 1024) | 0} KB — passing through`
    );
    return input;
  }
  const start = Date.now();
  let bitmap;
  try {
    bitmap = await createImageBitmap(input.blob, {
      imageOrientation     : 'from-image',
      premultiplyAlpha     : 'none',
      colorSpaceConversion : 'default',
    });

    // Cap longest side at REENCODE_MAX_DIM, preserving aspect ratio.
    let w = bitmap.width;
    let h = bitmap.height;
    let scaled = false;
    const longest = Math.max(w, h);
    if (longest > REENCODE_MAX_DIM) {
      const s = REENCODE_MAX_DIM / longest;
      w = Math.round(w * s);
      h = Math.round(h * s);
      scaled = true;
    }

    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d', { alpha: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);
    const srcSize = `${bitmap.width}×${bitmap.height}`;   // before close(), see above
    bitmap.close?.();

    const { blob, quality } = await encodeWithinBudget(c, 'image/webp', maxKB);
    const ms    = Date.now() - start;
    const inKB  = (input.blob.size / 1024) | 0;
    const outKB = (blob.size / 1024)       | 0;
    console.info(
      `[ProductCopier] 📷 reencoded ${label || 'image'}: ` +
      `${srcSize} ${input.mimeType.replace('image/','')} (${inKB} KB) → ` +
      `${w}×${h} webp (${outKB} KB, q${quality})${scaled ? ' [scaled to fit cap]' : ''}, ${ms}ms`
    );
    return { base64: await blobToBase64(blob), mimeType: 'image/webp', blob };
  } catch (e) {
    bitmap?.close?.();
    console.warn(`[ProductCopier] ⚠️ reencode failed for ${label || 'image'} (using original):`, e?.message);
    return input;
  }
}

// Encode a canvas, stepping the quality down until the file fits maxKB (see
// SIZE_BUDGET). maxKB 0/undefined = no budget, one encode at full quality.
async function encodeWithinBudget(canvas, type, maxKB) {
  let blob, quality;
  for (quality of SIZE_BUDGET.qualitySteps) {
    blob = await canvas.convertToBlob({ type, quality });
    if (!maxKB || blob.size <= maxKB * 1024) break;
  }
  return { blob, quality };
}

// ── Description image embedding ───────────────────────────────────────────────
// Why scope replacement to the <img src="..."> attribute instead of a global
// string replace? Two CDN URLs can share a prefix (e.g. img.png and
// img.png?w=500). A global split/join on the prefix would corrupt the longer
// URL. Operating at the tag-then-attribute level guarantees no collision.
async function embedDescImages(html) {
  if (!html) return { html: '' };

  const allSrcs = [...html.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]);
  const toFetch = [...new Set(allSrcs.filter(u => u && !u.startsWith('data:') && !u.startsWith('blob:')))];
  if (!toFetch.length) return { html };

  const urlMap = new Map();
  for (let i = 0; i < toFetch.length; i += LIMITS.descBatchSize) {
    const batch   = toFetch.slice(i, i + LIMITS.descBatchSize);
    const settled = await Promise.allSettled(batch.map(async url => {
      const res = await fetchAsBase64(url, LIMITS.descImageBytes, LIMITS.descFetchMs);
      return res ? { url, dataUrl: `data:${res.mimeType};base64,${res.base64}` } : null;
    }));
    settled.forEach(r => { if (r.status === 'fulfilled' && r.value) urlMap.set(r.value.url, r.value.dataUrl); });
  }

  // For every <img …> tag, rewrite its src attribute only when we have a
  // replacement. Function-form replace avoids `$n` interpolation issues that
  // could arise if the data URL ever contained backreference syntax.
  const out = html.replace(/<img\b[^>]*?>/gi, tag =>
    tag.replace(/(\bsrc\s*=\s*)(["'])([^"']+)\2/i, (full, pre, q, src) =>
      urlMap.has(src) ? `${pre}${q}${urlMap.get(src)}${q}` : full
    )
  );
  return { html: out };
}

// ── Gemini AI extraction ──────────────────────────────────────────────────────
// rewriteRules is optional. When present and enabled, a single Gemini call
// both extracts AND rewrites — no second round-trip needed.
async function aiExtractGemini(pageHtml, pageUrl, apiKey, rewriteRules = null) {
  if (!apiKey) throw new Error('مفتاح Gemini API مفقود');

  const cleanHtml  = stripForAI(pageHtml);
  const useRewrite = rewriteRules?.enabled && (rewriteRules.titleRules || rewriteRules.descRules || rewriteRules.examples);
  const prompt     = useRewrite
    ? buildRewritePrompt(pageUrl, cleanHtml, rewriteRules)
    : buildExtractPrompt(pageUrl, cleanHtml);

  // Rewriting requires more creative latitude than pure extraction.
  const temperature    = useRewrite ? 0.4 : 0.1;
  // Rewritten descriptions can be longer than raw-extracted ones.
  const maxOutputTokens = useRewrite ? 2048 : 1024;

  const { text } = await callGemini(prompt, { temperature, maxOutputTokens }, apiKey);
  const parsed = parseGeminiJson(text, 'aiExtractGemini');
  // We deliberately drop parsed.images even if Gemini returns one — popup.js
  // pairs this AI text with images from the DOM scraper, which is more
  // reliable. See buildExtractPrompt comment for why.
  return {
    title       : (parsed.title       ?? '').trim(),
    description : (parsed.description ?? '').trim(),
    aiRewritten : useRewrite,
  };
}

// ── Gemini call: retry, then fall back ───────────────────────────────────────
// Every Gemini request goes through here. The key travels in the
// x-goog-api-key header, never the URL (invariant 5), and the reply is
// constrained to one JSON document (responseMimeType). Busy answers — 429
// rate limit, 500/502/503/504 overload — get a second try 1.5 s later, then
// the next model in GEMINI_MODELS; a timeout or 404 (model retired or
// renamed) skips straight to the next model. Anything else (bad key, bad
// request) is thrown at once, since another model wouldn't fix it. Returns
// the reply text and the model used.
const GEMINI_RETRYABLE = new Set([429, 500, 502, 503, 504]);

async function callGemini(prompt, { temperature, maxOutputTokens }, apiKey) {
  let lastError = null;
  for (const model of GEMINI_MODELS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) await new Promise(r => setTimeout(r, 1500));
      let resp;
      try {
        resp = await fetch(model.endpoint, {
          method  : 'POST',
          headers : { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body    : JSON.stringify({
            contents         : [{ parts: [{ text: prompt }] }],
            generationConfig : {
              temperature,
              maxOutputTokens,
              responseMimeType : 'application/json',
              thinkingConfig   : model.thinkingConfig,
            },
          }),
          signal  : AbortSignal.timeout(LIMITS.aiFetchMs),
        });
      } catch (e) {
        lastError = e.name === 'TimeoutError' ? new Error('انتهت مهلة Gemini') : e;
        console.warn(`[ProductCopier] Gemini ${model.id} try ${attempt}: ${lastError.message}`);
        if (e.name === 'TimeoutError') break;
        continue;
      }
      if (resp.ok) {
        const data = await resp.json();
        if (model.id !== GEMINI_MODEL) console.info(`[ProductCopier] Gemini answered via fallback ${model.id}`);
        return { text: (data.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim(), model: model.id };
      }
      const err = await resp.json().catch(() => ({}));
      lastError = new Error(err.error?.message ?? `Gemini HTTP ${resp.status}`);
      console.warn(`[ProductCopier] Gemini ${model.id} try ${attempt}: HTTP ${resp.status}`);
      if (resp.status === 404) break;
      if (!GEMINI_RETRYABLE.has(resp.status)) throw lastError;
    }
  }
  throw new Error(`Gemini غير متاح حالياً على النموذجين، جرّب بعد دقيقة (${lastError?.message ?? ''})`);
}

// ── Gemini AI rewrite (paste-time) ───────────────────────────────────────────
// Purpose: transform an already-extracted title + description into the user's
// store style. The DOM scraper has already done the hard work — Gemini just
// translates to Arabic (if needed) and applies the rules + examples.
//
// Why a separate function from aiExtractGemini?
//   The extract path needs the entire page HTML (12 KB) for context. The
//   rewrite path needs only the structured title + description, which is
//   typically <2 KB. This makes the rewrite prompt ~5x cheaper and ~3x faster.
async function aiRewriteGemini(title, description, sourceUrl, apiKey, rewriteRules, imageCount = 0) {
  if (!apiKey) throw new Error('مفتاح Gemini API مفقود');
  if (!rewriteRules || (!rewriteRules.titleRules && !rewriteRules.descRules && !rewriteRules.examples)) {
    throw new Error('لا توجد قواعد إعادة كتابة محفوظة');
  }
  if (!title?.trim()) throw new Error('لا يوجد عنوان لإعادة كتابته');

  const prompt = buildRewriteOnlyPrompt(title, description, sourceUrl, rewriteRules, imageCount);

  const { text, model } = await callGemini(prompt, {
    temperature     : 0.4,                // creative latitude for rewriting
    // 3072, not 2048: besides the HTML description the reply now carries
    // the SEO title/description, URL, subtitle, tags and photo ALT texts.
    maxOutputTokens : 3072,
  }, apiKey);
  const parsed = parseGeminiJson(text, 'aiRewriteGemini');
  const str = v => (typeof v === 'string' ? v.trim() : '');
  // Length limits are applied in popup.js, which also builds these fields
  // when rewrite is off; here we only make sure the types are right.
  return {
    title          : str(parsed.title),
    description    : str(parsed.description),
    seoTitle       : str(parsed.seoTitle),
    seoDescription : str(parsed.seoDescription),
    slug           : str(parsed.slug),
    subtitle       : str(parsed.subtitle),
    tags           : [].concat(parsed.tags ?? []).map(str).filter(Boolean),
    // One per photo, in order; kept positional (blanks included) so ALT #n
    // stays with photo #n.
    imageAlts      : [].concat(parsed.imageAlts ?? []).map(str),
    usedFallback   : model !== GEMINI_MODEL,
    aiRewritten    : true,
  };
}

// ── Prompt: rewrite-only ─────────────────────────────────────────────────────
// Takes the already-extracted title + description (not raw HTML) and asks
// Gemini to produce the same product in the store's voice. Much shorter than
// the extract+rewrite prompt because we skip the 12 KB of page HTML.
function buildRewriteOnlyPrompt(title, description, sourceUrl, rules, imageCount = 0) {
  const titleRulesBlock = rules.titleRules?.trim()
    ? `\nقواعد العنوان:\n${rules.titleRules.trim()}`
    : '';

  const descRulesBlock = rules.descRules?.trim()
    ? `\nقواعد الوصف:\n${rules.descRules.trim()}`
    : '';

  const examplesBlock = rules.examples?.trim()
    ? `\n\nأمثلة من المتجر (استخدمها لفهم الأسلوب المطلوب، لا تنسخها):\n${rules.examples.trim()}`
    : '';

  // Trim very long extracted descriptions so we don't waste tokens on noise.
  // Images go first: with «تضمين صور الوصف» on, each <img> carries a base64
  // data: URL, so a photo near the top could fill the whole 4000-char window
  // and leave Gemini no real text to rewrite (it would then make it up).
  const safeDesc = (description ?? '').replace(/<img\b[^>]*>/gi, '').slice(0, 4000);

  // Why ask for ALT text here? It rides on the same call, and Gemini words it
  // from the product name and description like the rest. It can't see the
  // photos, so it varies them by the product's features rather than claiming
  // what each picture shows.
  const altsBlock = imageCount > 0
    ? `\n5. اكتب نص ALT لكل صورة من صور المنتج (${imageCount} صور بالترتيب، الأولى صورة الغلاف): الأول يذكر اسم المنتج ونوعه بوضوح، وكل نص بعده يذكر المنتج مع ميزة أو تفصيل مختلف من الوصف. نص عادي قصير ومناسب لمحركات البحث، 100 حرف كحد أقصى، بلا تكرار وبلا كلمة "صورة"`
    : '';
  const altsShape = imageCount > 0
    ? `,"imageAlts":["${imageCount} نصوص ALT بالترتيب"]`
    : '';

  // Why the "جودة سلة" block? Salla scores every product 0–100 and has AI
  // grade the name and description on exactly these points (help.salla.sa,
  // "product content quality"). The selling rules (outcome over specs, FAB,
  // problem-first opening, reassurance only from the source, banned filler)
  // are adapted from Salla's own description prompt (salla.com/tools/
  // ai-prompts/prod-desc-001). Its mobile second version is left out (Salla
  // has one description field), and so is its «افتراض» marker, which would
  // end up on the product page; assumptions are simply forbidden instead. The store's own rules above still win; the
  // block only fills in what they don't say. The extra fields (SEO title,
  // meta description, URL, subtitle, tags) are scored items in Salla's
  // checklist that the paste step fills.
  return `أنت خبير في كتابة محتوى المنتجات للتجارة الإلكترونية بالعربية مع خبرة في SEO.

مهمتك:
1. ترجم العنوان والوصف إلى العربية إن لم يكونا بها
2. أعد كتابة العنوان والوصف بالعربية وفق القواعد والأمثلة أدناه
3. حسّن النص لـ SEO العربي: أدرج الكلمات المفتاحية بشكل طبيعي في النص، لا تكرارها بشكل مبالغ
4. اكتب حقول SEO والعنوان الفرعي والوسوم الموصوفة في شكل JSON أدناه${altsBlock}${titleRulesBlock}${descRulesBlock}${examplesBlock}

معايير جودة سلة (طبّقها فيما لا تحدده قواعد المتجر؛ عند أي تعارض في البنية أو اللهجة تتقدّم قواعد المتجر):
- العنوان: يوضح نوع المنتج ويذكر العلامة التجارية أو الموديل أو أهم مواصفة، بلا رموز داخلية أو أرقام وحدها.
- قبل الكتابة حلّل داخلياً ولا تكتب التحليل: لمن المنتج؟ ما النتيجة التي يشتريه من أجلها فعلاً (عملياً وعاطفياً)؟ وما آخر تردد عنده قبل الشراء؟
- الوصف يبيع النتيجة التي يعيشها العميل، لا قائمة مواصفات: لكل ميزة اذكر الميزة ← ما تعنيه له ← القيمة أو الإحساس (إطار FAB).
- الفقرة الافتتاحية تبدأ بالمشكلة أو الرغبة التي يحلّها المنتج ثم تقدّمه كحل.
- اكتب المميزات كفوائد تخاطب القارئ مباشرة (تحصل على، تقدر، يخليك)، والمواصفات الجافة مكانها قسم المواصفات التقنية إن وُجد.
- كن محدداً وحسياً: الملمس وطريقة الاستخدام ولحظة الاستخدام الفعلية، لا عبارات تصلح لأي سلعة.
- يجيب الوصف عن: ما المنتج؟ ما أهم مميزاته؟ كيف يُستخدم؟ لمن هو؟ ويذكر الخامة والمقاسات ومحتويات العلبة إن وردت في المصدر.
- طمئن العميل في الخاتمة بما ذكره المصدر فقط (ضمان، منشأ، إرجاع، محتويات العلبة)، واختمها بدعوة واضحة للشراء.
- ممنوع: «جودة عالية»، «الأفضل»، «منتج رائع»، «نقدّم لكم»، المبالغة، والحشو.
- الصدق: لا تنسب مكوّناً أو شهادة أو نتيجة أو رقماً أو ضماناً لم يرد في العنوان أو الوصف الأصلي، ولا تفترض شيئاً.
- أدرج كلمات البحث التي يكتبها العميل بشكل طبيعي دون تكلّف.

${sourceUrl ? `المصدر الأصلي: ${sourceUrl}\n` : ''}العنوان الأصلي:
${title}

الوصف الأصلي (HTML):
${safeDesc}

أرجع JSON بهذا الشكل:
{"title":"العنوان بالعربية","description":"الوصف HTML بالعربية مع الحفاظ على <p>, <ul>, <li>, <strong>","seoTitle":"عنوان صفحة المنتج لمحركات البحث، 60 حرفاً كحد أقصى","seoDescription":"وصف صفحة المنتج لمحركات البحث: جملة أو جملتان كاملتان تذكران المنتج وفائدته الأساسية، نص عادي بلا HTML، من 110 إلى 150 حرفاً ولا تتجاوز 150 أبداً","slug":"english-url-slug بأحرف إنجليزية صغيرة وأرقام وشرطات فقط، من 3 إلى 6 كلمات","subtitle":"عبارة قصيرة تظهر تحت اسم المنتج وتبرز فائدة واحدة، 50 حرفاً كحد أقصى","tags":["3 إلى 5 وسوم عربية قصيرة، كلمة أو كلمتان، بلا #"]${altsShape}}`;
}

// ── Prompt: extract only (no rewrite) ────────────────────────────────────────
// We deliberately ask for only title + description, NOT images. The DOM
// scraper handles images far more reliably than Gemini does — Gemini tends
// to hallucinate URLs from CSS sprite identifiers, srcset fragments, and
// other DOM noise. popup.js merges DOM-extracted images with this AI text.
function buildExtractPrompt(url, html) {
  return `You are a product data extractor. Extract info from this e-commerce page HTML.
URL: ${url}
HTML: ${html.slice(0, LIMITS.aiPromptChars)}
Return JSON in this shape:
{"title":"product name in original language","description":"clean HTML description preserving <p>, <ul>, <li>, <strong>, <em>"}
Rules: description should be the actual product description from the page (features, specs, marketing copy) — NOT just the title repeated. If no real description exists, return an empty string for description.`;
}

// ── Prompt: extract + translate + rewrite + SEO (single call) ────────────────
// Everything happens in one Gemini call:
//   1. Extract raw product data from the page HTML (any language)
//   2. Translate title and description to Arabic
//   3. Rewrite using the store's title rules, description rules, and examples
//   4. Optimise for Arabic Google SEO (natural keyword integration, not stuffed)
function buildRewritePrompt(url, html, rules) {
  const examplesBlock = rules.examples?.trim()
    ? `\n\nأمثلة من المتجر (استخدمها لفهم الأسلوب المطلوب، لا تنسخها):\n${rules.examples.trim()}`
    : '';

  const titleRulesBlock = rules.titleRules?.trim()
    ? `\nقواعد العنوان:\n${rules.titleRules.trim()}`
    : '';

  const descRulesBlock = rules.descRules?.trim()
    ? `\nقواعد الوصف:\n${rules.descRules.trim()}`
    : '';

  return `أنت خبير في كتابة محتوى المنتجات للتجارة الإلكترونية بالعربية مع خبرة في SEO.

مهمتك:
1. استخرج بيانات المنتج من HTML أدناه (قد يكون المحتوى بالصينية أو الإنجليزية أو العربية)
2. ترجم العنوان والوصف إلى العربية إن لم يكونا بها
3. أعد كتابة العنوان والوصف بالعربية وفق القواعد والأمثلة أدناه
4. حسّن النص لـ SEO العربي: أدرج الكلمات المفتاحية بشكل طبيعي في النص، لا تكرارها بشكل مبالغ${titleRulesBlock}${descRulesBlock}${examplesBlock}

URL: ${url}
HTML:
${html.slice(0, LIMITS.aiPromptChars)}

أرجع JSON بهذا الشكل (بدون الصور — يتولى استخراجها مكوّن آخر):
{"title":"العنوان بالعربية","description":"الوصف HTML بالعربية مع الحفاظ على <p>, <ul>, <li>, <strong>"}`;
}

// ── HTML stripping ────────────────────────────────────────────────────────────
// Removes scripts, styles, nav, footer etc. before sending to AI.
// Typical saving: ~70% of raw HTML tokens.
function stripForAI(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(header|nav|footer|aside|iframe|noscript)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\s{3,}/g, ' ')
    .replace(/\n{3,}/g, '\n');
}

// ── Utilities ─────────────────────────────────────────────────────────────────
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result.split(',')[1]);
    reader.onerror   = reject;
    reader.readAsDataURL(blob);
  });
}

function guessMime(url) {
  const lower = url.toLowerCase();
  if (lower.includes('.png'))  return 'image/png';
  if (lower.includes('.webp')) return 'image/webp';
  if (lower.includes('.gif'))  return 'image/gif';
  if (lower.includes('.avif')) return 'image/avif';
  if (lower.includes('.svg'))  return 'image/svg+xml';
  return 'image/jpeg';
}

// MIME → file extension. Centralised so adding a new format is one line.
// Avoids the previous bug where 'image/svg+xml' produced a 'svg+xml' filename.
function mimeToExt(mime) {
  const map = {
    'image/jpeg'    : 'jpg',
    'image/jpg'     : 'jpg',
    'image/png'     : 'png',
    'image/webp'    : 'webp',
    'image/gif'     : 'gif',
    'image/avif'    : 'avif',
    'image/bmp'     : 'bmp',
    'image/svg+xml' : 'svg',
  };
  return map[mime?.toLowerCase()] ?? 'jpg';
}

// Robust JSON extraction from Gemini's response.
//   - Strips ``` and ```json fences
//   - Walks the string looking for the FIRST balanced { ... } block
//     (the previous `/\{[\s\S]*\}/` was greedy and would over-match when
//     Gemini returned multiple JSON-like fragments separated by prose).
function extractJSON(text) {
  if (!text) return null;
  const cleaned = text
    .replace(/^\s*```(?:json|JSON)?\s*/m, '')
    .replace(/\s*```\s*$/m, '')
    .trim();

  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (esc) { esc = false; continue; }
    if (ch === '\\' && inStr) { esc = true; continue; }
    if (ch === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (ch === '{') { if (start === -1) start = i; depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0 && start !== -1) return cleaned.slice(start, i + 1);
    }
  }
  return null;
}

// Robustly parse a Gemini text response into an object, tolerating:
//   - trailing prose / whitespace / a second JSON object (Gemini sometimes
//     emits the rewritten product followed by an "explanation" object)
//   - markdown ```json fences
//   - whitespace around the object
// Throws with a helpful diagnostic that includes the raw response (truncated)
// when neither a direct parse nor extractJSON yields valid JSON.
function parseGeminiJson(text, context = 'gemini') {
  if (!text) throw new Error('Gemini لم يُرجع JSON صالحاً (استجابة فارغة)');

  // Strategy 1: try parsing the trimmed text directly. Works for the common
  // case of a clean { ... } body.
  try { return JSON.parse(text); } catch { /* fall through */ }

  // Strategy 2: walk the string with a brace-balanced parser to find the
  // first complete top-level object, then parse just that. This handles
  // trailing content of any shape: prose, second object, stray characters.
  const candidate = extractJSON(text);
  if (candidate) {
    try { return JSON.parse(candidate); } catch (e) {
      console.warn(
        `[ProductCopier] ❌ ${context}: extracted JSON failed to parse:`,
        e.message,
        '\nextracted:', candidate.slice(0, 500),
        '\nraw response (first 500 chars):', text.slice(0, 500)
      );
    }
  }

  // Strategy 3: give up. Surface the raw response so we can diagnose later.
  console.warn(
    `[ProductCopier] ❌ ${context}: could not recover JSON from response. ` +
    `Raw response (first 800 chars):\n${text.slice(0, 800)}`
  );
  throw new Error('Gemini لم يُرجع JSON صالحاً');
}
