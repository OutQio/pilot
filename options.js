// options.js
'use strict';

// Keep in sync with the constant in background.js.
// If you upgrade the Gemini model, change it in both files.
const GEMINI_MODEL = 'gemini-3.6-flash';

// ── DOM refs ──────────────────────────────────────────────────────────────────
const apiKeyInput      = document.getElementById('apiKey');
const btnSave          = document.getElementById('btnSave');
const btnTest          = document.getElementById('btnTest');
const apiStatus        = document.getElementById('apiStatus');
const toggleEye        = document.getElementById('toggleEye');
const embedDescCheck   = document.getElementById('embedDescImages');
const normalizeCheck   = document.getElementById('normalizeImages');
const imgLimitRange    = document.getElementById('imgLimit');
const imgLimitVal      = document.getElementById('maxImgVal');
const maxImageKBSelect = document.getElementById('maxImageKB');
const promoTitleInput  = document.getElementById('promoTitle');
const btnSaveSettings  = document.getElementById('btnSaveSettings');
const settingsStatus   = document.getElementById('settingsStatus');

// Pilot Hub
const hubUrlInput      = document.getElementById('hubUrl');
const hubKeyInput      = document.getElementById('hubKey');
const toggleHubEye     = document.getElementById('toggleHubEye');
const btnSaveHub       = document.getElementById('btnSaveHub');
const btnTestHub       = document.getElementById('btnTestHub');
const hubStatus        = document.getElementById('hubStatus');

// Keep in sync with UPSCALE.defaultHubUrl in background.js.
const DEFAULT_HUB_URL  = 'https://pilot.ranin.dpdns.org';

// Upscale settings (chrome.storage.local.upscaleSettings). Their own key, so
// neither the hub save nor the performance save can wipe them.
const upScaleSelect    = document.getElementById('upScale');
const upMaxOutput      = document.getElementById('upMaxOutput');
const upSmallBelow     = document.getElementById('upSmallBelow');
const upDefaultPick    = document.getElementById('upDefaultPick');
const upDefaultQuality = document.getElementById('upDefaultQuality');
const btnSaveUpscale   = document.getElementById('btnSaveUpscale');
const upscaleStatus    = document.getElementById('upscaleStatus');

// Keep in sync with UPSCALE_DEFAULTS in popup.js (and the fallbacks in
// background.js's UPSCALE / SIZE_BUDGET).
const UPSCALE_DEFAULTS = Object.freeze({ scale: 4, maxOutput: 1600, smallBelow: 800, defaultPick: 'cover', defaultQuality: 'fast' });
const DEFAULT_MAX_IMAGE_KB = 300;

// Rewrite rules
const enableRewrite    = document.getElementById('enableRewrite');
const rewriteFields    = document.getElementById('rewriteFields');
const titleRulesInput  = document.getElementById('titleRules');
const descRulesInput   = document.getElementById('descRules');
const styleExamples    = document.getElementById('styleExamples');
const btnSaveRewrite   = document.getElementById('btnSaveRewrite');
const rewriteStatus    = document.getElementById('rewriteStatus');

// ── Helpers ───────────────────────────────────────────────────────────────────
// Why do errors stay? A failed save or key test that vanished after a few
// seconds was easy to miss; it now stays until the next action in that
// section. Success and progress still clear on their own. A success also
// means the section's changes are saved.
function showStatus(el, msg, type, durationMs = 4000) {
  clearTimeout(el._hideTimer);
  el.textContent = msg;
  el.className   = `status show ${type}`;
  if (type !== 'error') el._hideTimer = setTimeout(() => { el.className = 'status'; }, durationMs);
  if (type === 'success') markSaved(el.closest('.section'));
}

// ── Unsaved changes ───────────────────────────────────────────────────────────
// Settings has a Save button per section, and a changed field used to be lost
// silently when the tab closed. Editing a field marks its section; saving it
// clears the mark; leaving with a marked section asks first.
const dirtySections = new Set();
function markSaved(section) {
  if (!section) return;
  dirtySections.delete(section);
  section.classList.remove('dirty');
}
document.addEventListener('input', e => {
  const section = e.target.closest?.('.section');
  if (!section?.querySelector('.btn-primary')) return;
  dirtySections.add(section);
  section.classList.add('dirty');
});
window.addEventListener('beforeunload', e => {
  if (dirtySections.size) e.preventDefault();
});

const GEMINI_ENDPOINT =
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

// ── Rewrite toggle — dim/enable the fields section ───────────────────────────
function applyRewriteToggle() {
  rewriteFields.classList.toggle('disabled', !enableRewrite.checked);
}
enableRewrite.addEventListener('change', applyRewriteToggle);

// ── Load saved values ─────────────────────────────────────────────────────────
async function init() {
  const { geminiKey, settings, rewriteRules, hub, upscaleSettings } =
    await chrome.storage.local.get(['geminiKey', 'settings', 'rewriteRules', 'hub', 'upscaleSettings']);

  if (geminiKey) apiKeyInput.value = geminiKey;
  hubUrlInput.value = hub?.url || DEFAULT_HUB_URL;
  if (hub?.key) hubKeyInput.value = hub.key;

  const s = settings ?? {};
  embedDescCheck.checked = s.embedDescImages !== false;
  normalizeCheck.checked = s.normalizeImages !== false;
  imgLimitRange.value    = s.imgLimit        ?? 8;
  imgLimitVal.textContent = imgLimitRange.value;
  maxImageKBSelect.value = String(s.maxImageKB ?? DEFAULT_MAX_IMAGE_KB);
  promoTitleInput.value  = s.promoTitle ?? '';

  const u = { ...UPSCALE_DEFAULTS, ...upscaleSettings };
  upScaleSelect.value    = String(u.scale);
  upMaxOutput.value      = String(u.maxOutput);
  upSmallBelow.value     = String(u.smallBelow);
  upDefaultPick.value    = u.defaultPick;
  upDefaultQuality.value = u.defaultQuality;

  // Rewrite rules
  // Saved rules, or the built-in set from default_rules.js when none are saved.
  const r = effectiveRewriteRules(rewriteRules);
  enableRewrite.checked      = r.enabled    ?? false;
  titleRulesInput.value      = r.titleRules ?? '';
  descRulesInput.value       = r.descRules  ?? '';
  styleExamples.value        = r.examples   ?? '';
  applyRewriteToggle();
}
init();

// ── Live range label ──────────────────────────────────────────────────────────
imgLimitRange.addEventListener('input', () => {
  imgLimitVal.textContent = imgLimitRange.value;
});

// ── Show / hide API key ───────────────────────────────────────────────────────
toggleEye.addEventListener('click', () => {
  apiKeyInput.type = apiKeyInput.type === 'password' ? 'text' : 'password';
});

// ── Save API key ──────────────────────────────────────────────────────────────
btnSave.addEventListener('click', async () => {
  const key = apiKeyInput.value.trim();
  if (!key) return showStatus(apiStatus, '⚠️ أدخل المفتاح أولاً.', 'error');
  await chrome.storage.local.set({ geminiKey: key });
  showStatus(apiStatus, '✅ تم حفظ المفتاح!', 'success');
});

// ── Test API key ──────────────────────────────────────────────────────────────
// Saves the key on success so the user doesn't have to click Save separately.
btnTest.addEventListener('click', async () => {
  const key = apiKeyInput.value.trim();
  if (!key) return showStatus(apiStatus, '⚠️ أدخل المفتاح أولاً.', 'error');

  showStatus(apiStatus, '⏳ جاري الاختبار...', 'info', 30_000);
  btnTest.disabled = true;

  try {
    // Send the key as a header rather than a query string so it doesn't
    // appear in DevTools / browser network history.
    const resp = await fetch(GEMINI_ENDPOINT, {
      method  : 'POST',
      headers : {
        'Content-Type'  : 'application/json',
        'x-goog-api-key': key,
      },
      body    : JSON.stringify({
        contents         : [{ parts: [{ text: 'Reply with the single word OK' }] }],
        // thinkingLevel 'minimal' keeps the model's silent chain-of-thought from
        // eating the whole maxOutputTokens budget on this tiny test. Same
        // setting background.js sends to this model (GEMINI_MODELS).
        generationConfig : { maxOutputTokens: 20, thinkingConfig: { thinkingLevel: 'minimal' } },
      }),
      signal  : AbortSignal.timeout(15_000),
    });

    if (resp.ok) {
      await chrome.storage.local.set({ geminiKey: key });
      showStatus(apiStatus, '✅ مفتاح Gemini يعمل! تم الحفظ.', 'success');
    } else {
      const err = await resp.json().catch(() => ({}));
      showStatus(apiStatus, `❌ ${err.error?.message ?? resp.status}`, 'error');
    }
  } catch (e) {
    showStatus(apiStatus, `❌ خطأ في الاتصال: ${e.message}`, 'error');
  } finally {
    btnTest.disabled = false;
  }
});

// ── Pilot Hub: save + test ────────────────────────────────────────────────────
toggleHubEye.addEventListener('click', () => {
  hubKeyInput.type = hubKeyInput.type === 'password' ? 'text' : 'password';
});

function readHubInputs() {
  const url = (hubUrlInput.value.trim() || DEFAULT_HUB_URL).replace(/\/+$/, '');
  return { url, key: hubKeyInput.value.trim() };
}

btnSaveHub.addEventListener('click', async () => {
  const hub = readHubInputs();
  if (!/^https:\/\//.test(hub.url)) return showStatus(hubStatus, '⚠️ العنوان يجب أن يبدأ بـ https://', 'error');
  if (!hub.key) return showStatus(hubStatus, '⚠️ أدخل مفتاح الفريق أولاً.', 'error');
  await chrome.storage.local.set({ hub });
  showStatus(hubStatus, '✅ تم الحفظ! فعّل «تكبير الصور» من لوحة Pilot.', 'success');
});

// Like the Gemini test, a successful test also saves, so one click is enough.
btnTestHub.addEventListener('click', async () => {
  const hub = readHubInputs();
  // https only: the test sends the team key, which must never travel in
  // cleartext (invariant 12).
  if (!/^https:\/\//.test(hub.url)) return showStatus(hubStatus, '⚠️ العنوان يجب أن يبدأ بـ https://', 'error');
  if (!hub.key) return showStatus(hubStatus, '⚠️ أدخل مفتاح الفريق أولاً.', 'error');
  showStatus(hubStatus, '⏳ جاري الاتصال بخادم التكبير...', 'info', 20_000);
  btnTestHub.disabled = true;
  try {
    const resp = await fetch(`${hub.url}/health`, {
      headers : { 'x-pilot-key': hub.key },
      cache   : 'no-store',
      signal  : AbortSignal.timeout(15_000),
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok || body.status !== 'ok') {
      showStatus(hubStatus, `❌ الآي ماك لم يستجب (HTTP ${resp.status}). تأكد أنه يعمل ومتصل بالإنترنت.`, 'error', 8000);
    } else if (!body.keyValid) {
      showStatus(hubStatus, '❌ مفتاح الفريق غير صحيح.', 'error', 8000);
    } else if (!body.upscayl) {
      showStatus(hubStatus, '⚠️ الاتصال يعمل لكن Upscayl غير مثبت على الآي ماك.', 'error', 8000);
    } else {
      await chrome.storage.local.set({ hub });
      showStatus(hubStatus, `✅ متصل! Pilot Hub ${body.version} جاهز. تم الحفظ.`, 'success', 6000);
    }
  } catch (e) {
    showStatus(hubStatus, `❌ تعذّر الاتصال: ${e.name === 'TimeoutError' ? 'انتهت المهلة' : e.message}`, 'error', 8000);
  } finally {
    btnTestHub.disabled = false;
  }
});

// ── Save performance settings ─────────────────────────────────────────────────
btnSaveSettings.addEventListener('click', async () => {
  await chrome.storage.local.set({
    settings: {
      embedDescImages : embedDescCheck.checked,
      normalizeImages : normalizeCheck.checked,
      imgLimit        : parseInt(imgLimitRange.value, 10),
      maxImageKB      : parseInt(maxImageKBSelect.value, 10),
      promoTitle      : promoTitleInput.value.trim().slice(0, 25),
    },
  });
  showStatus(settingsStatus, '✅ تم حفظ الإعدادات!', 'success');
});

// ── Save upscale settings ─────────────────────────────────────────────────────
btnSaveUpscale.addEventListener('click', async () => {
  await chrome.storage.local.set({
    upscaleSettings: {
      scale         : parseInt(upScaleSelect.value, 10),
      maxOutput     : parseInt(upMaxOutput.value, 10),
      smallBelow    : parseInt(upSmallBelow.value, 10),
      defaultPick   : upDefaultPick.value,
      defaultQuality: upDefaultQuality.value,
    },
  });
  showStatus(upscaleStatus, '✅ تم حفظ إعدادات التكبير! تُطبَّق فوراً في لوحة Pilot.', 'success');
});

// ── Save rewrite rules ────────────────────────────────────────────────────────
// Stored under a separate 'rewriteRules' key so it doesn't collide with
// the existing 'settings' object and stays easy to clear independently.
btnSaveRewrite.addEventListener('click', async () => {
  const titleRules = titleRulesInput.value.trim();
  const descRules  = descRulesInput.value.trim();
  const examples   = styleExamples.value.trim();

  // All three boxes empty = "go back to the built-in rules" (default_rules.js).
  // Saving the empty set lets effectiveRewriteRules fall back to them, so
  // Gemini is never left with no rules to follow.
  if (!titleRules && !descRules && !examples) {
    await chrome.storage.local.set({
      rewriteRules: { enabled: enableRewrite.checked, titleRules: '', descRules: '', examples: '' },
    });
    titleRulesInput.value = DEFAULT_REWRITE_RULES.titleRules;
    descRulesInput.value  = DEFAULT_REWRITE_RULES.descRules;
    styleExamples.value   = DEFAULT_REWRITE_RULES.examples;
    return showStatus(rewriteStatus, '✅ رجعت القواعد المدمجة في Pilot.', 'success');
  }

  await chrome.storage.local.set({
    rewriteRules: {
      enabled   : enableRewrite.checked,
      titleRules,
      descRules,
      examples,
    },
  });
  showStatus(rewriteStatus, '✅ تم حفظ قواعد إعادة الكتابة!', 'success');
});
