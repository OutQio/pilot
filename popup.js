// popup.js
'use strict';

// ══════════════════════════════════════════════════════════════════════════════
// BusyButton
// Encapsulates the spinner / icon / label state for a single action button.
// Previously: setBusy() and setIdle() each took 5 arguments and were called
// with the same 4 DOM refs every single time. Now the refs are bound once.
// ══════════════════════════════════════════════════════════════════════════════
class BusyButton {
  constructor({ btn, spinner, icon, label }) {
    this._btn     = btn;
    this._spinner = spinner;
    this._icon    = icon;
    this._label   = label;
  }

  busy(msg) {
    this._btn.disabled = true;
    this._spinner.classList.add('on');
    this._icon.style.display = 'none';
    this._label.textContent  = msg;
  }

  idle(msg) {
    this._btn.disabled = false;
    this._spinner.classList.remove('on');
    this._icon.style.display = '';
    this._label.textContent  = msg;
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// ProgressBar
// Thin wrapper so callers don't need to reach into sub-elements directly.
// ══════════════════════════════════════════════════════════════════════════════
class ProgressBar {
  constructor({ wrap, fill, label }) {
    this._wrap  = wrap;
    this._fill  = fill;
    this._label = label;
  }

  show(pct, msg) {
    this._wrap.classList.add('on');
    this._fill.style.width    = `${pct}%`;
    this._label.textContent   = msg;
  }

  hide() { this._wrap.classList.remove('on'); }
}

// ══════════════════════════════════════════════════════════════════════════════
// UI helpers
// ══════════════════════════════════════════════════════════════════════════════
function setStatus(el, msg, type) {
  el.textContent = msg;
  el.className   = `status on ${type}`;
}
function clearStatus(el) { el.className = 'status'; }

// "129 ر.س" for riyals, "12.99 USD" for other currencies, "129" when the
// source page didn't say.
function formatPrice(price) {
  if (!price?.amount) return '';
  return price.currency === 'SAR' ? `${price.amount} ر.س` : [price.amount, price.currency].filter(Boolean).join(' ');
}

// Salla stores sell in riyals, so a price copied in another currency is
// almost certainly wrong as-is. Unknown currency → no warning.
function foreignCurrencyWarning(price) {
  return price?.amount && price.currency && price.currency !== 'SAR'
    ? `⚠️ السعر بعملة ${price.currency} — راجعه قبل الحفظ`
    : '';
}

// ── Salla quality fields ─────────────────────────────────────────────────────
// Salla scores every product 0–100 and counts these fields in its checklist.
// Gemini writes them when rewrite is on. Without it (or when it leaves one
// out) the SEO title and description fall back to the product's own name and
// description text, which still earns those points. The limits are Salla's
// own: the SEO inputs have maxlength 70 / 160, the promo title 25. The meta
// description is held to 155 because Google cuts longer ones in results.
const SEO_TITLE_MAX = 70;
const SEO_DESC_MAX  = 155;

// Block tags get a trailing space first, or "<p>A)</p><p>B</p>" reads "A)B".
function plainText(html = '') {
  const spaced = String(html).replace(/<\/(?:p|li|h[1-6]|div|tr|td|th|blockquote)>|<br\s*\/?>/gi, '$& ');
  return new DOMParser().parseFromString(spaced, 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
}

// Titles here are "brand - type - colour": drop whole trailing parts before
// cutting a word in half.
function clampTitle(text, max) {
  let s = String(text ?? '').replace(/\s+/g, ' ').trim();
  while (s.length > max && s.includes(' - ')) s = s.slice(0, s.lastIndexOf(' - '));
  return clampAtWord(s, max);
}

// Why not clampAtWord for the meta description? It stopped mid-sentence
// («… دون زيادة في»), and Google shows exactly that. End on the last full
// sentence that fits; only when none does, cut at a word and add "…". A dot
// counts only when a space or the end follows, so "1.43" isn't a sentence end.
function clampSentence(text, max) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  let end = -1;
  for (const m of s.matchAll(/[.!?؟](?=\s|$)/g)) {
    if (m.index >= max) break;
    end = m.index;
  }
  return end >= max * 0.5 ? s.slice(0, end + 1) : `${clampAtWord(s, max - 1)}…`;
}

// Description text for the meta description when Gemini didn't write one.
// The store's rules open the description with the product name in bold,
// which the SEO title already carries, so skip it.
function seoDescFromHtml(title, descHtml) {
  const text = plainText(descHtml);
  const name = String(title ?? '').replace(/\s+/g, ' ').trim();
  return name && text.startsWith(name) ? text.slice(name.length).trim() : text;
}

// Cut at the last space before `max` so a word isn't chopped in half.
function clampAtWord(text, max) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s،,.:;\-–]+$/, '');
}

// "Sony WH-1000XM5 Headphones" → "sony-wh-1000xm5-headphones". An Arabic
// title with no Latin words gives '' and the URL is left to Salla.
function toSlug(text) {
  const s = String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.length <= 80 ? s : s.slice(0, 80).replace(/-[^-]*$/, '');
}

function qualityFields(title, descHtml, ai, promoTitle) {
  return {
    seoTitle      : clampTitle(ai?.seoTitle || title, SEO_TITLE_MAX),
    seoDescription: clampSentence(ai?.seoDescription || seoDescFromHtml(title, descHtml) || title, SEO_DESC_MAX),
    slug          : toSlug(ai?.slug || title),
    subtitle      : clampAtWord(ai?.subtitle, 60),
    promoTitle    : clampAtWord(promoTitle, 25),
    tags          : [...new Set((ai?.tags ?? []).map(t => clampAtWord(t.replace(/^#+/, ''), 30)).filter(Boolean))].slice(0, 5),
  };
}

// ALT text per pasted photo, keyed by its filename (product-N). Gemini writes
// one per copied photo when rewrite is on; they're matched back by the
// photo's position in the copied list (originalUrl), so a photo that failed
// to download doesn't shift the rest. Without Gemini, or for a photo it gave
// no ALT, the product name stands in, numbered after the cover so no two
// photos share one. 125 characters is the usual limit.
function imageAlts(title, images, copiedUrls = [], aiAlts = []) {
  return Object.fromEntries(images.map((im, i) => {
    const pos = copiedUrls.indexOf(im.originalUrl);
    const ai  = clampAtWord(aiAlts[pos >= 0 ? pos : i], 125);
    const alt = ai || (i === 0 ? clampTitle(title, 125) : `${clampTitle(title, 112)} - صورة ${i + 1}`);
    return [String(im.filename).replace(/\.[^.]+$/, ''), alt];
  }));
}

// Salla's checklist wants 4–5 photos and a real description (worth 12 of the
// 100 points), so say so right after Copy while the source page is still open.
function qualityWarnings(data) {
  const n = data.images?.length ?? 0;
  return [
    n < 4 && `📷 ${n} صورة فقط — سلة تحتسب الجودة على 4 إلى 5 صور`,
    !data.description && '📝 لا يوجد وصف — تخسر 12% من جودة سلة، أضف وصفاً قبل الحفظ',
  ].filter(Boolean);
}

function showPreview(data) {
  document.getElementById('previewTitle').textContent = data.title || 'بدون عنوان';
  // Title, price and barcode come from the source page, so they go in via
  // textContent rather than the innerHTML string below.
  const badges = document.getElementById('previewBadges');
  badges.innerHTML  =
    `<span class="pbadge pbadge-blue">📷 ${data.images?.length ?? 0} صورة</span>` +
    `<span class="pbadge pbadge-green">📝 ${data.description ? 'وصف ✓' : 'لا وصف'}</span>` +
    (data.aiExtracted  ? '<span class="pbadge pbadge-purple">🤖 AI</span>'   : '') +
    (data.aiRewritten  ? '<span class="pbadge pbadge-orange">✍️ مُعاد كتابته</span>' : '');
  for (const text of [data.price && `💰 ${formatPrice(data.price)}`, data.barcode && `🏷️ ${data.barcode}`]) {
    if (!text) continue;
    const span = document.createElement('span');
    span.className   = 'pbadge';
    span.textContent = text;
    badges.append(span);
  }
  document.getElementById('preview').classList.add('on');
}

// Why one shared flag for Copy and Paste? Both start with awaits, so a
// double-click used to start two runs (two sets of photos in Salla, tags
// ticked then unticked), and a Copy during a Paste would swap the product
// underneath it. init() also re-runs when Settings change; it must not
// re-enable Paste in the middle of one.
let working = false;

function setPasteReady(hasData) {
  document.getElementById('btnPaste').disabled        = working || !hasData;
  document.getElementById('btnClear').style.display   = hasData ? 'block' : 'none';
}

// ══════════════════════════════════════════════════════════════════════════════
// Wire up BusyButton / ProgressBar instances
// ══════════════════════════════════════════════════════════════════════════════
const copyBtn  = new BusyButton({
  btn    : document.getElementById('btnCopy'),
  spinner: document.getElementById('copySpinner'),
  icon   : document.getElementById('copyIcon'),
  label  : document.getElementById('copyLabel'),
});
const pasteBtn = new BusyButton({
  btn    : document.getElementById('btnPaste'),
  spinner: document.getElementById('pasteSpinner'),
  icon   : document.getElementById('pasteIcon'),
  label  : document.getElementById('pasteLabel'),
});
const copyBar  = new ProgressBar({
  wrap : document.getElementById('copyProgress'),
  fill : document.getElementById('copyProgressFill'),
  label: document.getElementById('copyProgressLabel'),
});
const pasteBar = new ProgressBar({
  wrap : document.getElementById('pasteProgress'),
  fill : document.getElementById('pasteProgressFill'),
  label: document.getElementById('pasteProgressLabel'),
});

const copyStatus     = document.getElementById('copyStatus');
const pasteStatus    = document.getElementById('pasteStatus');
const rewriteToggle  = document.getElementById('rewriteToggle');
const rewriteRow     = document.getElementById('rewriteRow');
const upscaleToggle  = document.getElementById('upscaleToggle');
const upscaleRow     = document.getElementById('upscaleRow');
const upscaleBox     = document.getElementById('upscaleBox');
const upscaleOpts    = document.getElementById('upscaleOpts');
const upThumbs       = document.getElementById('upThumbs');
const upThumbsEmpty  = document.getElementById('upThumbsEmpty');
const upSummary      = document.getElementById('upSummary');

// Keep in sync with UPSCALE_DEFAULTS in options.js (and the fallbacks in
// background.js's UPSCALE / SIZE_BUDGET).
const UPSCALE_DEFAULTS     = Object.freeze({ scale: 4, maxOutput: 1600, smallBelow: 800, defaultPick: 'cover', defaultQuality: 'fast' });
const DEFAULT_MAX_IMAGE_KB = 300;
let upCfg    = { ...UPSCALE_DEFAULTS };
// The starting selection from Settings ("which photos start ticked":
// 'all' | 'cover' | 'small' | 'none'), or null once the user has tapped a
// thumbnail by hand. Thumbnails finish loading after it is applied, and only
// 'small' should re-evaluate them when their real size arrives.
let upPreset = null;

document.getElementById('footerVersion').textContent =
  `pilot ${chrome.runtime.getManifest().version}`;

// ══════════════════════════════════════════════════════════════════════════════
// Initialise on popup open
// ══════════════════════════════════════════════════════════════════════════════
async function init() {
  const { productData, geminiKey, rewriteRules, hub, upscalePrefs, upscaleSettings, settings } =
    await chrome.storage.local.get(['productData', 'geminiKey', 'rewriteRules', 'hub', 'upscalePrefs', 'upscaleSettings', 'settings']);

  upCfg = { ...UPSCALE_DEFAULTS, ...upscaleSettings };
  if (productData) {
    showPreview(productData);
    setPasteReady(true);
  }
  renderUpThumbs(productData?.images ?? []);

  // Rewrite toggle: only enabled when BOTH a Gemini key exists AND there are
  // saved rewrite rules. Default-on if the user has enabled rewrite in options;
  // they can flip it per-paste from the popup.
  // Saved rules, or the built-in set from default_rules.js when none are saved.
  const rules    = effectiveRewriteRules(rewriteRules);
  const hasRules = !!(rules.titleRules || rules.descRules || rules.examples);
  const canRewrite = !!geminiKey && hasRules;
  rewriteToggle.checked  = canRewrite && rules.enabled !== false;
  rewriteToggle.disabled = !canRewrite;
  // toggle(), not add(): init() runs again when Settings change, and a row
  // disabled on first load must come back once the key or rules are saved.
  rewriteRow.classList.toggle('disabled', !canRewrite);
  rewriteRow.title =
    !geminiKey ? 'أضف مفتاح Gemini في الإعدادات لتفعيل إعادة الكتابة' :
    !hasRules  ? 'أضف قواعد إعادة الكتابة في الإعدادات لتفعيل هذا الخيار' :
                 'تفعيل/إيقاف إعادة كتابة العنوان والوصف بأسلوب متجرك قبل اللصق';

  // Upscale switch: needs the Pilot Hub team key from Settings. Only on/off
  // is remembered (under 'upscalePrefs'); quality and which photos start
  // ticked come from the upscale settings every time the popup opens.
  const canUpscale = !!hub?.key;
  upscaleToggle.checked  = canUpscale && !!upscalePrefs?.enabled;
  upscaleToggle.disabled = !canUpscale;
  document.getElementById(upCfg.defaultQuality === 'best' ? 'upQBest' : 'upQFast').checked = true;
  const maxKB = settings?.maxImageKB ?? DEFAULT_MAX_IMAGE_KB;
  // \u2066…\u2069 isolate the Latin bits so "300 KB" doesn't flip to "KB 300"
  // inside the Arabic sentence.
  const ltr = t => `\u2066${t}\u2069`;
  upSummary.textContent =
    `${ltr(`×${upCfg.scale}`)} حتى ${ltr(`${upCfg.maxOutput}px`)} · حجم الصورة ${maxKB ? `≤ ${ltr(`${maxKB} KB`)}` : 'بدون حد'} ·`;
  upscaleRow.classList.toggle('disabled', !canUpscale);
  upscaleRow.title = canUpscale
    ? 'تكبير الصور بدقة أعلى على الآي ماك (Upscayl) قبل اللصق'
    : 'أضف مفتاح Pilot Hub في الإعدادات لتفعيل تكبير الصور';
  applyUpscaleToggle();
}
init();

// Why listen for changes? A popup was rebuilt every time it opened, so it
// always saw the latest Settings. The side panel stays open while the user
// edits Settings in another tab, so re-read them when they're saved.
// productData and upscalePrefs are left out: this panel writes those itself,
// and re-running init() would reset the photo picks mid-task.
const SETTINGS_KEYS = ['geminiKey', 'rewriteRules', 'hub', 'upscaleSettings', 'settings'];
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && SETTINGS_KEYS.some(k => k in changes)) init();
});

function upscaleChoice() {
  return {
    quality  : document.querySelector('input[name="upQuality"]:checked')?.value === 'best' ? 'best' : 'fast',
    scale    : upCfg.scale,
    maxOutput: upCfg.maxOutput,
    picks    : [...upThumbs.querySelectorAll('.up-thumb.on')].map(b => b.dataset.url),
  };
}
function applyUpscaleToggle() {
  const on = upscaleToggle.checked && !upscaleToggle.disabled;
  upscaleOpts.hidden = !on;
  upscaleBox.classList.toggle('on', on);
}
upscaleToggle.addEventListener('change', async () => {
  applyUpscaleToggle();
  await chrome.storage.local.set({ upscalePrefs: { enabled: upscaleToggle.checked } });
});

// ── Upscale photo picker ──────────────────────────────────────────────────────
// One thumbnail per copied photo, loaded straight from the source store. Its
// natural size tells us whether it counts as "small" (upCfg.smallBelow);
// a photo whose size can't be read is treated as small, since the service
// worker skips anything that wouldn't actually get bigger anyway.
function setThumb(btn, on) {
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', String(on));
}
function isSmall(btn) {
  const longest = Number(btn.dataset.longest);
  return !longest || longest < upCfg.smallBelow;
}
function applyUpPreset(name) {
  upPreset = name;
  upThumbs.querySelectorAll('.up-thumb').forEach((btn, i) => setThumb(btn,
    name === 'all' || (name === 'cover' && i === 0) || (name === 'small' && isSmall(btn))));
}
function renderUpThumbs(urls) {
  upThumbs.replaceChildren();
  upThumbsEmpty.hidden = urls.length > 0;
  urls.forEach((url, i) => {
    const btn  = document.createElement('button');
    const img  = document.createElement('img');
    const size = document.createElement('span');
    btn.type = 'button';
    btn.className   = 'up-thumb';
    btn.dataset.url = url;
    btn.title       = `صورة ${i + 1}${i === 0 ? ' (الغلاف)' : ''}`;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.src = url;
    size.className   = 'up-size';
    size.textContent = '…';
    img.addEventListener('load', () => {
      const longest = Math.max(img.naturalWidth, img.naturalHeight);
      btn.dataset.longest = String(longest);
      size.textContent = `${longest}px`;
      size.classList.toggle('small', longest < upCfg.smallBelow);
      if (upPreset === 'small') setThumb(btn, isSmall(btn));
    });
    img.addEventListener('error', () => { size.textContent = '؟'; });
    btn.addEventListener('click', () => {
      upPreset = null;
      setThumb(btn, !btn.classList.contains('on'));
    });
    btn.append(img, size);
    upThumbs.append(btn);
  });
  applyUpPreset(upCfg.defaultPick);
}
document.getElementById('btnSettings').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

// ══════════════════════════════════════════════════════════════════════════════
// COPY  — always DOM-based now. Gemini was removed from the copy step because
// its only useful job there (cleaner Arabic title/description) is more
// appropriate as a paste-time decision: the user often wants to copy from
// several stores in a row and only rewrite when actually pasting.
// ══════════════════════════════════════════════════════════════════════════════
document.getElementById('btnCopy').addEventListener('click', async () => {
  if (working) return;
  working = true;
  clearStatus(copyStatus);
  copyBtn.busy('جاري الاستخراج...');
  copyBar.hide();

  try {
    const { settings } = await chrome.storage.local.get(['settings']);
    const imgLimit       = settings?.imgLimit       ?? 8;
    const embedDescImgs  = settings?.embedDescImages !== false;

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!canReadPage(tab)) {
      setStatus(copyStatus, UNREADABLE_PAGE_MSG, 'error');
      return;
    }

    const productData = await extractWithDOM(tab, imgLimit);

    if (!productData?.title) {
      copyBar.hide();
      setStatus(copyStatus, '❌ لم يتم العثور على بيانات منتج.\nتأكد أنك على صفحة منتج.', 'error');
      return;
    }

    // ── Embed description images (optional) ──────────────────────────────────
    copyBar.show(80, `📥 جاري تحميل ${productData.images?.length ?? 0} صورة...`);
    if (embedDescImgs && productData.description) {
      const res = await chrome.runtime.sendMessage({
        action: 'fetchDescriptionImages',
        html  : productData.description,
      });
      productData.description = res?.html ?? productData.description;
    }

    // ── Persist and update UI ─────────────────────────────────────────────────
    copyBar.show(100, '✅ اكتمل!');
    await chrome.storage.local.set({ productData });
    showPreview(productData);
    renderUpThumbs(productData.images ?? []);
    setPasteReady(true);

    setStatus(
      copyStatus,
      [
        '✅ تم النسخ!',
        `📷 ${productData.images?.length ?? 0} صورة`,
        `📝 الوصف: ${productData.description ? '✓' : '✗'}`,
        `💰 السعر: ${formatPrice(productData.price) || '✗'}`,
        `🏷️ الباركود: ${productData.barcode || '✗'}`,
        productData.brand && `™️ العلامة التجارية: ${productData.brand}`,
        productData.mpn && `🔢 الموديل (MPN): ${productData.mpn}`,
        foreignCurrencyWarning(productData.price),
        ...qualityWarnings(productData),
      ].filter(Boolean).join('\n'),
      'success'
    );

  } catch (err) {
    console.error('[Copy]', err);
    // Chrome's own wording when it refuses a page ("Cannot access contents
    // of the page…", "…cannot be scripted") means nothing to the team.
    const refused = /cannot access|cannot be scripted|must request permission/i.test(err.message);
    setStatus(copyStatus, refused ? UNREADABLE_PAGE_MSG : `❌ خطأ: ${err.message}`, 'error');
  } finally {
    working = false;
    copyBtn.idle('نسخ من هذه الصفحة');
    setTimeout(() => copyBar.hide(), 1500);
  }
});

// Why check the tab before copying? The side panel stays open while the user
// moves between tabs, so Copy is easily pressed on a page Chrome never lets
// an extension read: its own pages (chrome://extensions, the new tab page),
// the Web Store, other extensions. Chrome then throws a raw English error.
// Such tabs also come back without a url: the url is only exposed for sites
// Pilot's host permission covers.
const UNREADABLE_PAGE_MSG =
  '❌ لا يستطيع Pilot قراءة هذه الصفحة.\n' +
  'افتح صفحة المنتج في المتجر ثم اضغط نسخ (صفحات Chrome الداخلية ومتجر الإضافات لا يمكن قراءتها).\n' +
  'إذا كانت صفحة منتج عادية: من chrome://extensions ← Pilot ← التفاصيل ← الوصول إلى المواقع، اختر «في كل المواقع».';

function canReadPage(tab) {
  const url = tab?.url ?? '';
  if (!/^https?:\/\//i.test(url)) return false;
  return !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url);
}

// ── DOM extraction path ───────────────────────────────────────────────────────
async function extractWithDOM(tab, imgLimit) {
  copyBar.show(20, '🔍 جاري تحليل الصفحة...');

  // Inject image-limit setting before running the extractor
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func  : limit => { window.__copySettings = { imgLimit: limit }; },
    args  : [imgLimit],
  });
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files : ['content_copy.js'],
  });
  // content_copy.js may still be fetching a Shopify barcode; it exposes that
  // as window.__copiedProductReady (capped at 4 s inside the scraper).
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func  : async () => { await window.__copiedProductReady; return window.__copiedProduct ?? null; },
  });

  copyBar.show(60, '📦 البيانات جاهزة...');
  return result;
}

// ══════════════════════════════════════════════════════════════════════════════
// PASTE
// ══════════════════════════════════════════════════════════════════════════════
document.getElementById('btnPaste').addEventListener('click', async () => {
  if (working) return;
  working = true;
  clearStatus(pasteStatus);

  const { productData } = await chrome.storage.local.get(['productData']);
  if (!productData) {
    working = false;
    setStatus(pasteStatus, '⚠️ لا توجد بيانات منسوخة. اضغط نسخ أولاً.', 'error');
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!isSallaTab(tab.url)) {
    working = false;
    setStatus(
      pasteStatus,
      '❌ يرجى الانتقال إلى صفحة إضافة منتج في سلة:\nhttps://s.salla.sa/products/new',
      'error'
    );
    return;
  }

  pasteBtn.busy('جاري اللصق...');
  pasteBar.hide();

  // Tracks the outcome of the optional Gemini rewrite step so the final
  // paste status can show whether rewriting actually ran. Without this we'd
  // overwrite a "rewrite failed" warning with the "paste OK" success message
  // and the user would never see the failure reason.
  let rewriteOutcome = 'skipped';   // 'skipped' | 'ok' | 'failed:<reason>'
  let upscaleLine    = '';

  try {
    // ── (Optional) Rewrite title + description with Gemini before pasting ───
    // The toggle is only enabled in init() when both a Gemini key AND saved
    // rewrite rules are present, so we don't need to re-validate here. We
    // pass the already-extracted title+description (not the page HTML), which
    // makes the prompt ~95% smaller than the old extract+rewrite prompt.
    let title = productData.title;
    let description = productData.description;
    let aiFields = null;   // Gemini's SEO / subtitle / tags, when it ran
    if (rewriteToggle.checked && !rewriteToggle.disabled) {
      pasteBar.show(10, '✍️ Gemini يعيد كتابة المنتج بأسلوب متجرك...');
      const { geminiKey, rewriteRules: savedRules } =
        await chrome.storage.local.get(['geminiKey', 'rewriteRules']);
      const rewriteRules = effectiveRewriteRules(savedRules);
      console.info('[ProductCopier] rewrite request:', {
        hasKey       : !!geminiKey,
        rulesEnabled : !!rewriteRules?.enabled,
        hasTitleRules: !!rewriteRules?.titleRules,
        hasDescRules : !!rewriteRules?.descRules,
        hasExamples  : !!rewriteRules?.examples,
        title        : productData.title?.slice(0, 80),
        descChars    : productData.description?.length ?? 0,
      });
      let ai;
      try {
        ai = await chrome.runtime.sendMessage({
          action: 'aiRewrite',
          title       : productData.title,
          description : productData.description,
          sourceUrl   : productData.sourceUrl,
          imageCount  : productData.images?.length ?? 0,
          apiKey      : geminiKey,
          rewriteRules,
        });
      } catch (e) {
        // sendMessage itself can throw when the SW disconnects mid-flight.
        ai = { error: e.message };
      }
      console.info('[ProductCopier] rewrite response:', ai && {
        hasTitle: !!ai.title,
        titleChars: ai.title?.length,
        descChars: ai.description?.length,
        error: ai.error,
      });

      // ai === undefined happens when the service worker is stale (old build
      // that doesn't recognise 'aiRewrite') and silently drops the message.
      // Treat any of {undefined, missing title, error field} as a soft failure
      // and fall back to the original DOM data.
      if (!ai || ai.error || !ai.title) {
        const reason = ai?.error
          || (ai === undefined ? 'الخدمة لم تستجب — أعد تحميل الإضافة' : 'استجابة فارغة');
        rewriteOutcome = `failed:${reason}`;
        console.warn('[ProductCopier] rewrite failed:', reason);
      } else {
        title = ai.title.trim() || title;
        description = ai.description?.trim() || description;
        aiFields = ai;
        rewriteOutcome = 'ok';
        console.info('[ProductCopier] rewrite OK — new title:', title.slice(0, 80));
      }
    }

    // ── Fetch + normalise product images ─────────────────────────────────────
    let imagesBase64 = [];
    if (productData.images?.length) {
      const { settings } = await chrome.storage.local.get(['settings']);
      const normalize = settings?.normalizeImages !== false;     // default ON
      const maxKB     = settings?.maxImageKB ?? DEFAULT_MAX_IMAGE_KB;
      let upscale     = upscaleToggle.checked && !upscaleToggle.disabled ? upscaleChoice() : null;
      if (upscale && !upscale.picks.length) {
        upscale     = null;
        upscaleLine = 'ℹ️ لم تُحدَّد صور للتكبير';
      }
      pasteBar.show(30,
        upscale
          ? `⬆️ تكبير ${upscale.picks.length} صورة على الآي ماك... قد يستغرق دقيقة`
          : normalize
            ? `🎨 تجهيز ${productData.images.length} صورة بأسلوب متجرك...`
            : `⬇️ تحميل ${productData.images.length} صورة...`
      );
      imagesBase64 = await chrome.runtime.sendMessage({
        action   : 'fetchImages',
        urls     : productData.images,
        normalize,
        upscale,
        maxKB,
      }) ?? [];
      pasteBar.show(60, `✅ تم تجهيز ${imagesBase64.length} صورة`);

      // Same idea as rewriteOutcome: keep the upscale result visible in the
      // final status so a failed upscale doesn't hide behind "paste OK".
      if (upscale) {
        const done   = imagesBase64.filter(im => im.upscaled).length;
        const failed = imagesBase64.find(im => im.upscaleError)?.upscaleError;
        upscaleLine =
          done   ? `⬆️ تم تكبير ${done} صورة` :
          failed ? `⚠️ لم يتم تكبير الصور: ${failed}` :
                   '⬆️ الصور المحددة كبيرة بما يكفي، لم تحتج تكبيراً';
      }
    }

    // ── Inject pasteIntoSalla from paste_salla.js then call it ───────────────
    pasteBar.show(75, '📋 جاري لصق البيانات...');
    const { settings: pasteSettings } = await chrome.storage.local.get(['settings']);
    // Why world: 'MAIN'? Salla's form controls are Stencil components whose
    // properties and methods (the value setter, s-select's
    // getCachedSelectedItems, s-panel's collapsed, s-uploader's getFiles)
    // exist only in the page's own JS world. In the default isolated world
    // they're missing: text fields still filled via the inner <input>
    // fallback, but tags, brand, ALT text and opening the SEO panel all
    // silently failed (audit, 2026-12-10).
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world : 'MAIN',
      files : ['paste_salla.js'],
    });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world : 'MAIN',
      func  : (t, d, imgs, extras) => pasteIntoSalla(t, d, imgs, extras),
      args  : [title, description, imagesBase64, {
        price  : productData.price?.amount ?? null,
        barcode: productData.barcode ?? null,
        brand  : productData.brand ?? null,
        mpn    : productData.mpn ?? null,
        ...qualityFields(title, description, aiFields, pasteSettings?.promoTitle),
        imageAlts: imageAlts(title, imagesBase64, productData.images, aiFields?.imageAlts),
      }],
    });

    pasteBar.show(100, '✅ اكتمل!');

    // Build a rewrite-status line that's preserved regardless of paste outcome
    // — so a silent rewrite failure can never hide behind a paste-OK message.
    const rewriteLine =
      rewriteOutcome === 'ok'      ? `✍️ تم تطبيق إعادة الكتابة${aiFields?.usedFallback ? ' (بالنموذج الاحتياطي، الأساسي لم يكن متاحاً)' : ''}` :
      rewriteOutcome.startsWith('failed:')
        ? `⚠️ لم تتم إعادة الكتابة: ${rewriteOutcome.slice('failed:'.length)}`
        : '';

    const currencyLine = result?.priceOk ? foreignCurrencyWarning(productData.price) : '';
    const headLine = result?.success ? `✅ تم اللصق!` : `⚠️ اكتمل مع تنبيهات:`;
    const tone     = result?.success
      ? (rewriteOutcome.startsWith('failed:') || upscaleLine.startsWith('⚠️') || currencyLine ? 'warn' : 'success')
      : 'warn';
    setStatus(
      pasteStatus,
      [headLine, rewriteLine, upscaleLine, currencyLine, result?.message].filter(Boolean).join('\n'),
      tone
    );

  } catch (err) {
    console.error('[Paste]', err);
    setStatus(pasteStatus, `❌ خطأ: ${err.message}`, 'error');
  } finally {
    working = false;
    pasteBtn.idle('لصق البيانات في سلة');
    setTimeout(() => pasteBar.hide(), 2000);
  }
});

// ── Guard: only paste to salla.sa / salla.com domains ────────────────────────
// Why URL parsing instead of String#includes?
//   The old `url.includes('salla.sa')` matched anywhere in the URL — including
//   query strings — so https://evil.com/?ref=salla.sa would pass.
//   Compare against the parsed hostname instead, with a strict suffix match.
function isSallaTab(url = '') {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'salla.sa'  || host.endsWith('.salla.sa')
        || host === 'salla.com' || host.endsWith('.salla.com');
  } catch { return false; }
}

// ══════════════════════════════════════════════════════════════════════════════
// CLEAR
// ══════════════════════════════════════════════════════════════════════════════
document.getElementById('btnClear').addEventListener('click', async () => {
  await chrome.storage.local.remove(['productData']);
  document.getElementById('preview').classList.remove('on');
  renderUpThumbs([]);
  setPasteReady(false);
  clearStatus(copyStatus);
  clearStatus(pasteStatus);
  setStatus(copyStatus, '🗑️ تم مسح البيانات المنسوخة.', 'info');
});
