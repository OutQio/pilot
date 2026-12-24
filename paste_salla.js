// paste_salla.js
// Injected into the Salla product form tab by popup.js.
// Must be entirely self-contained — no references to popup scope.
//
// Salla's form uses Stencil.js custom web components:
//   <s-input>    — title, price, barcode (shadow DOM wraps a native <input>)
//   <s-editor>   — description     (Quill editor in normal DOM, not shadow)
//   <s-uploader> — images          (shadow DOM contains the file <input>)
//
// Standard DOM selectors like input[placeholder="..."] do NOT work here.
// Each component requires a specific technique documented inline.

// extras — { price, barcode, brand, mpn } from the source page plus the Salla
//          quality fields built in popup.js { seoTitle, seoDescription, slug,
//          subtitle, promoTitle, tags } and imageAlts { 'product-1': alt, … }.
//          Any may be null/empty, and a missing one is skipped without
//          failing the paste.
// Async because tags and brand are <s-select>s that update after a tick; the
// popup's executeScript awaits the returned promise.
// eslint-disable-next-line no-unused-vars -- called by popup.js via chrome.scripting.executeScript
async function pasteIntoSalla(titleText, descHtml, imagesBase64, extras) {
  'use strict';

  const log   = [];
  let titleOk = false, descOk = false, imagesOk = false, priceOk = false, barcodeOk = false;

  // ── Helper: trigger reactivity on a Stencil component ────────────────────────
  // Stencil components intercept .value via their prototype's property descriptor.
  // Setting el.value directly bypasses the setter and the component never updates.
  // We must call descriptor.set.call(el, value) to go through the reactive path.
  //
  // Walks the prototype chain so we still find the descriptor when Stencil
  // places it on a parent class (e.g. some s-input subclasses extend a base).
  function findValueSetter(el) {
    let proto = Object.getPrototypeOf(el);
    while (proto && proto !== HTMLElement.prototype && proto !== Object.prototype) {
      const d = Object.getOwnPropertyDescriptor(proto, 'value');
      if (d?.set) return d.set;
      proto = Object.getPrototypeOf(proto);
    }
    return null;
  }

  function setStencilValue(el, value) {
    if (!el) return;
    try {
      const setter = findValueSetter(el);
      if (setter) {
        setter.call(el, value);
        el.dispatchEvent(new CustomEvent('input',    { bubbles: true, detail: { value } }));
        el.dispatchEvent(new CustomEvent('change',   { bubbles: true, detail: { value } }));
        el.dispatchEvent(new CustomEvent('s-change', { bubbles: true, detail: { value } }));
        return;
      }
    } catch { /* component doesn't expose a descriptor — fall through */ }
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // Fill an <s-input>: the Stencil path, plus (belt-and-suspenders) the native
  // input inside its shadow DOM in case Stencil's reactive path misses it.
  function fillSInput(sInput, value) {
    setStencilValue(sInput, value);
    const inner = sInput.shadowRoot?.querySelector('input');
    if (inner) {
      const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      nativeSetter ? nativeSetter.call(inner, value) : (inner.value = value);
      inner.dispatchEvent(new Event('input',  { bubbles: true }));
      inner.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  // ── 1. TITLE ─────────────────────────────────────────────────────────────────
  try {
    // Prefer the product-name field; fall back to any s-input on the page.
    const sInput = document.querySelector('s-input[placeholder*="اسم المنتج"]')
                ?? document.querySelector('s-lingual-field s-input')
                ?? document.querySelector('s-input');

    if (sInput) {
      fillSInput(sInput, titleText);
      titleOk = true;
      log.push('✅ العنوان: تم');
    } else {
      log.push('⚠️ لم يُعثر على حقل اسم المنتج — هل أنت في صفحة إضافة منتج؟');
    }
  } catch (e) { log.push(`❌ العنوان: ${e.message}`); }

  // ── 2. DESCRIPTION ───────────────────────────────────────────────────────────
  //
  // Why not qlEditor.innerHTML = html?
  //   Quill renders from its internal Delta state, NOT from the DOM.
  //   Writing innerHTML updates the DOM visually but Quill's Delta doesn't change,
  //   so on the next repaint Quill re-renders and overwrites our content.
  //
  // Why not setStencilValue(sEditor, html)?
  //   The value reaches the component but Quill strips all formatting (bullets,
  //   bold, alignment) because it doesn't recognise it as a paste event.
  //
  // What actually works:
  //   Dispatch a ClipboardEvent('paste') with a DataTransfer carrying text/html.
  //   Quill always listens for paste on its .ql-editor div and runs its own
  //   clipboard.convert() (HTML → Delta) which correctly preserves:
  //     ✅ <ul>/<li> bullet lists   ✅ <strong>/<em>   ✅ <h1>–<h3>
  //     ✅ ql-align-center          ✅ <a> links        ✅ <img> embeds
  //
  // Why pre-inject RTL classes instead of clicking the toolbar button?
  //   The toolbar button applies RTL to Quill's *internal* selection, which cannot
  //   be set programmatically (browser Range API and execCommand both use the
  //   browser's native selection, which Quill ignores). Pre-injecting
  //   ql-direction-rtl + ql-align-right into the HTML means Quill's clipboard
  //   parser stores them in the Delta directly — identical to what Quill writes
  //   when a user clicks the button themselves.
  try {
    const qlEditor = document.querySelector('.ql-editor[contenteditable="true"]');

    if (qlEditor && typeof DataTransfer !== 'undefined') {
      // Focus + select-all so the paste *replaces* any existing content.
      qlEditor.focus();
      try { document.execCommand('selectAll'); } catch { /* not available in all environments */ }

      // Why a <template>, and why strip handlers here as well as at Copy?
      // A <div>'s innerHTML builds live elements, so an <img onerror=…> runs
      // the moment it's parsed — inside the Salla admin. Template content is
      // inert. The HTML may also come from Gemini rather than the scraper,
      // and Quill parses whatever we hand it, so clean it right before use.
      const tmp = document.createElement('template');
      tmp.innerHTML = descHtml;
      tmp.content.querySelectorAll('script, style, iframe, object, embed').forEach(n => n.remove());
      tmp.content.querySelectorAll('*').forEach(n => {
        for (const { name, value } of [...n.attributes]) {
          if (/^on/i.test(name) || /^\s*javascript:/i.test(value)) n.removeAttribute(name);
        }
      });
      // Pre-inject RTL classes for Arabic content.
      if (/[\u0600-\u06FF\u0750-\u077F]/.test(descHtml)) {
        tmp.content.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, blockquote, pre').forEach(el => {
          el.classList.add('ql-direction-rtl', 'ql-align-right');
        });
      }
      const htmlToInsert = tmp.innerHTML;

      // Dispatch the paste event — Quill's handler runs clipboard.convert() on it.
      const dt = new DataTransfer();
      dt.setData('text/html', htmlToInsert);
      dt.setData('text/plain', '');
      qlEditor.dispatchEvent(new ClipboardEvent('paste', {
        clipboardData : dt,
        bubbles       : true,
        cancelable    : true,
      }));

      // After Quill settles, sync the final rendered HTML back to s-editor's
      // Stencil state so the component considers itself "changed".
      const sEditor = document.querySelector('s-editor');
      if (sEditor) {
        setTimeout(() => {
          try {
            const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(sEditor), 'value');
            if (descriptor?.set) {
              const finalHtml = qlEditor.innerHTML;
              descriptor.set.call(sEditor, finalHtml);
              sEditor.dispatchEvent(new CustomEvent('s-change', {
                bubbles : true,
                detail  : { value: finalHtml },
              }));
            }
          } catch { /* best-effort */ }
        }, 150);
      }

      descOk = true;
      log.push('✅ الوصف: تم');
    } else {
      log.push('⚠️ لم يُعثر على حقل الوصف — الصق الوصف يدوياً');
    }
  } catch (e) { log.push(`❌ الوصف: ${e.message}`); }

  // ── 3. IMAGES ────────────────────────────────────────────────────────────────
  // <s-uploader> wraps FilePond inside its shadow DOM.
  // document.querySelector('input[type="file"]') finds nothing — must pierce shadow root.
  try {
    if (!imagesBase64?.length) {
      imagesOk = true;
      log.push('ℹ️ لا توجد صور');
    } else {
      // Convert base64 objects → File objects
      const files = imagesBase64.flatMap(d => {
        if (!d?.base64) return [];
        try {
          const { base64, mimeType = 'image/jpeg', filename = 'product.jpg' } = d;
          const bytes = atob(base64);
          const buf   = new Uint8Array(bytes.length);
          for (let i = 0; i < bytes.length; i++) buf[i] = bytes.charCodeAt(i);
          return [new File([buf], filename, { type: mimeType })];
        } catch { return []; }
      });

      if (!files.length) {
        log.push('⚠️ تعذّر تجهيز الصور — ارفعها يدوياً');
      } else {
        const fileInput = document.querySelector('s-uploader')
                            ?.shadowRoot
                            ?.querySelector('input[type="file"]');

        if (fileInput) {
          const dt = new DataTransfer();
          files.forEach(f => dt.items.add(f));

          // Use the native HTMLInputElement files setter to bypass Stencil's
          // property interception; then fire the events FilePond listens for.
          const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files')?.set;
          nativeSetter
            ? nativeSetter.call(fileInput, dt.files)
            : Object.defineProperty(fileInput, 'files', { value: dt.files, configurable: true });

          fileInput.dispatchEvent(new Event('change', { bubbles: true }));
          fileInput.dispatchEvent(new Event('input',  { bubbles: true }));

          imagesOk = true;
          log.push(`✅ الصور (${files.length}): تم`);
        } else {
          log.push('⚠️ لم يُعثر على مكان رفع الصور — ارفعها يدوياً');
        }
      }
    }
  } catch (e) { log.push(`❌ الصور: ${e.message}`); }

  // ── 4. PRICE + BARCODE ───────────────────────────────────────────────────────
  // Both are plain <s-input>s. The price field has id/name "price"; the
  // barcode field has no id or name, only its placeholder «أدخل الباركود».
  // Salla also has a separate GTIN field (id="gtin") that we leave alone.
  const fillOptional = (label, value, selector) => {
    try {
      if (!value) { log.push(`ℹ️ ${label}: غير موجود في صفحة المصدر`); return false; }
      const sInput = document.querySelector(selector);
      if (!sInput) { log.push(`⚠️ لم يُعثر على حقل ${label} في سلة`); return false; }
      fillSInput(sInput, String(value));
      log.push(`✅ ${label}: ${value}`);
      return true;
    } catch (e) { log.push(`❌ ${label}: ${e.message}`); return false; }
  };
  priceOk   = fillOptional('السعر',   extras?.price,   's-input#price, s-input[name="price"]');
  barcodeOk = fillOptional('الباركود', extras?.barcode, 's-input[placeholder*="الباركود"]');

  // ── <s-select> helpers (tags, brand) ─────────────────────────────────────────
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const norm  = s => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

  // Why not set <s-select>.value? Its options come from the store as you
  // search, and a value set directly never turns into a chosen item (tested
  // on the live form: the value changed, no tag appeared). So do what a
  // person does: open it (its inner .input-wrapper takes the click; the host
  // element doesn't), type in its search box (an <input type="search"> in a
  // nested <s-input>), then tick the option whose label matches — the
  // <label> inside that row's <s-checkbox> takes the click.
  //
  // Why search by the first word? Salla's search found «حماية شاشة» for
  // «حماية» but nothing for «حماية شاشة», so a full-phrase search alone would
  // miss existing multi-word tags and create duplicates. Only when no exact
  // label turns up does «إضافة (…)» create the tag in the store (tags only).
  // Returns true when `text` ends up among the chosen items.
  async function chooseInSelect(sSelect, text, { allowCreate }) {
    const want = norm(text);
    const chosen = async () => ((await sSelect.getCachedSelectedItems?.()) ?? []).map(i => norm(i.label));
    if ((await chosen()).includes(want)) return true;

    const findSearch = root => {
      for (const el of root.querySelectorAll('*')) {
        if (el.tagName === 'INPUT' && el.type === 'search') return el;
        const inner = el.shadowRoot && findSearch(el.shadowRoot);
        if (inner) return inner;
      }
      return null;
    };
    let input = findSearch(sSelect.shadowRoot);
    if (!input?.offsetParent) {
      (sSelect.shadowRoot.querySelector('.input-wrapper[role="button"]') ?? sSelect).click();
      await sleep(400);
      input = findSearch(sSelect.shadowRoot);
    }
    if (!input) return false;

    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const label = el => norm((el.shadowRoot ?? el).textContent);
    // Type `query`, then poll up to 3 s for `find()` to return something: the
    // local filter shows first and the store's results replace it after
    // (≈1.5 s for «مخمل» on the live form).
    const search = async (query, find) => {
      nativeSetter.call(input, query);
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      for (let t = 0; t < 12; t++) {
        await sleep(250);
        const hit = find();
        if (hit) return hit;
      }
      return null;
    };
    const exactRow = () => [...sSelect.shadowRoot.querySelectorAll('.option-row s-checkbox, .option-row')]
      .find(el => label(el) === want);

    const firstWord = String(text).trim().split(/\s+/)[0];
    let row = await search(firstWord, exactRow);
    if (!row && firstWord !== String(text).trim()) row = await search(text, exactRow);
    if (row) {
      ((row.shadowRoot ?? row).querySelector('label') ?? row).click();
    } else if (allowCreate) {
      const add = await search(text, () =>
        [...sSelect.shadowRoot.querySelectorAll('s-button')].find(b => /^إضافة\s*\(/.test(b.textContent.trim())));
      add?.click();
    }
    await sleep(600);
    return (await chosen()).includes(want);
  }

  // Tags and SEO sit in the collapsed «المعلومات المتقدمة» panel, and a
  // dropdown inside a collapsed panel won't open. Its <s-panel> has
  // `collapsable` + `collapsed` properties; clearing `collapsed` opens it
  // (clicking the header from script did nothing). Inner panels that aren't
  // collapsable are left as they are.
  function openPanelOf(el) {
    for (let p = el.closest('s-panel'); p; p = p.parentElement?.closest('s-panel')) {
      if (p.collapsable && p.collapsed) p.collapsed = false;
    }
  }

  function closeSelect(sSelect) {
    sSelect.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    document.body.click();
  }

  async function fillTags(tags) {
    if (!tags?.length) return;
    const sSelect = document.querySelector('s-select#tags');
    if (!sSelect) { log.push('⚠️ لم يُعثر على حقل الوسوم في سلة'); return; }
    try {
      openPanelOf(sSelect);
      await sleep(300);
      const missed = [];
      for (const tag of tags) {
        if (!(await chooseInSelect(sSelect, tag, { allowCreate: true }))) missed.push(tag);
      }
      closeSelect(sSelect);
      const added = tags.length - missed.length;
      if (added) qualityFilled.push(`الوسوم (${added})`);
      if (missed.length) log.push(`⚠️ الوسوم: أضفها يدوياً — ${missed.join('، ')}`);
    } catch (e) { log.push(`❌ الوسوم: ${e.message}`); }
  }

  // Only a brand the store already has: creating one is a store-wide change,
  // and a wrong guess would be worse than an empty field.
  async function pickBrand(brand) {
    if (!brand) return;
    const sSelect = document.querySelector('s-select#brand_id');
    if (!sSelect) return;
    try {
      const ok = await chooseInSelect(sSelect, brand, { allowCreate: false });
      closeSelect(sSelect);
      if (ok) qualityFilled.push('العلامة التجارية');
      else log.push(`ℹ️ العلامة التجارية «${brand}» غير موجودة في متجرك — اخترها أو أضفها يدوياً`);
    } catch (e) { log.push(`❌ العلامة التجارية: ${e.message}`); }
  }

  // ── 5. SALLA QUALITY FIELDS ──────────────────────────────────────────────────
  // Items Salla's product quality score counts. All optional: an empty value
  // is skipped without a log line (most products lack an MPN), and none of
  // them affects success. Note s-input#description is the SEO "وصف الصفحة";
  // the product description is the <s-editor> above.
  const qualityFilled = [];
  const fillQuiet = (label, value, selector) => {
    if (!value) return;
    try {
      const sInput = document.querySelector(selector);
      if (!sInput) { log.push(`⚠️ لم يُعثر على حقل ${label} في سلة`); return; }
      fillSInput(sInput, String(value));
      qualityFilled.push(label);
    } catch (e) { log.push(`❌ ${label}: ${e.message}`); }
  };
  fillQuiet('عنوان SEO',        extras?.seoTitle,       's-input#title');
  fillQuiet('وصف SEO',          extras?.seoDescription, 's-input#description');
  fillQuiet('رابط URL',         extras?.slug,           's-input#url');
  fillQuiet('العنوان الفرعي',   extras?.subtitle,       's-input#subtitle');
  fillQuiet('العنوان الترويجي', extras?.promoTitle,     's-input#promotional_title');
  fillQuiet('رمز MPN',          extras?.mpn,            's-input#mpn');
  await fillTags(extras?.tags);
  await pickBrand(extras?.brand);
  if (qualityFilled.length) log.push(`✅ حقول جودة سلة: ${qualityFilled.join('، ')}`);

  // ── 6. IMAGE ALT TEXT ────────────────────────────────────────────────────────
  // Why write FilePond metadata instead of typing into each card's ALT box?
  // The box (ALT → text → ✓) only sets the "alt" metadata on that photo's
  // FilePond item, and reads it back from there when reopened, so setting it
  // directly is the same result without opening an editor per photo. Salla
  // adds the rest of the metadata (url, images) when the upload finishes, so
  // wait for that first. Photos are matched by our filename (product-N, which
  // Salla keeps while converting to .webp), so photos already on the form
  // are left alone.
  async function fillImageAlts(alts) {
    const want = Object.keys(alts ?? {});
    if (!want.length) return;
    const uploader = document.querySelector('s-uploader');
    if (typeof uploader?.getFiles !== 'function') {
      log.push('⚠️ نص ALT: لم يُعثر على رافع الصور في سلة — أضفه يدوياً');
      return;
    }
    try {
      // FilePond statuses: 5 uploaded; 6, 8, 10 failed. Anything else is
      // still on its way.
      const settled = f => [5, 6, 8, 10].includes(f.file?.status);
      const baseName = f => String(f.file?.filename ?? '').replace(/\.[^.]+$/, '');
      const deadline = Date.now() + 45_000;
      let ours = [];
      while (Date.now() < deadline) {
        ours = (await uploader.getFiles()).filter(f => want.includes(baseName(f)));
        if (ours.length >= want.length && ours.every(settled)) break;
        await sleep(500);
      }
      let set = 0;
      for (const f of ours) {
        if (f.file?.status !== 5 || typeof f.file.setMetadata !== 'function') continue;
        f.file.setMetadata('alt', alts[baseName(f)]);
        set++;
      }
      if (set === want.length) log.push(`✅ نص ALT: ${set} صورة`);
      else log.push(`⚠️ نص ALT: أُضيف لـ ${set} من ${want.length} صور — البقية لم يكتمل رفعها، أضفه يدوياً`);
    } catch (e) { log.push(`❌ نص ALT: ${e.message}`); }
  }
  await fillImageAlts(extras?.imageAlts);

  return {
    // Why include imagesOk? Previously we returned success=true even when
    // image upload failed, which caused the popup to flash a green ✅ while
    // silently dropping all product photos. imagesOk defaults to true when
    // no images were provided, so a text-only paste still passes.
    // Price and barcode are optional extras and don't affect success.
    success  : titleOk && descOk && imagesOk,
    titleOk,
    descOk,
    imagesOk,
    priceOk,
    barcodeOk,
    qualityFilled,
    message  : log.join('\n'),
  };
}
