// content_copy.js
// Injected into the source product page. Extracts title, description, images,
// price and barcode. Result stored on window.__copiedProduct (read back by popup.js).
//
// Designed to be universal across e-commerce platforms — covers Salla, Shopify,
// WooCommerce, Magento, BigCommerce, OpenCart, PrestaShop, and generic stores
// that follow Schema.org / OpenGraph conventions.

(function () {
  'use strict';
  // Cleared first: if anything below throws, the popup would otherwise read
  // the product from this tab's previous Copy and save it as the new one.
  window.__copiedProduct = null;

  // Build stamp — bump on every change so we can verify in DevTools that
  // Chrome is loading the latest version (no cached service-worker copy).
  console.info('[ProductCopier] content_copy.js build 5.9.1 (prices with thousands marks, padded barcodes)');

  // ── Selector lists — defined once, used consistently throughout ──────────────
  // Order matters: more specific / higher-quality selectors come first.
  const TITLE_SELECTORS = [
    'h1.p-name',                                          // Salla / mokab.com
    'h1.product-single__title',                           // Shopify (Debut, Brooklyn)
    'h1.product__title',                                  // Shopify (Dawn)
    'h1.product_title',                                   // WooCommerce
    'h1.product-name',                                    // BigCommerce / generic
    'h1.productView-title',                               // BigCommerce (Cornerstone)
    'h1.entry-title',                                     // WordPress / WooCommerce
    'h1[itemprop="name"]',                                // Schema.org microdata
    'h1[data-product-title]',                             // generic data-attr
    '#productTitle',                                      // Amazon
    '.product-title h1',
    '.product-name h1',
    '.product-info h1',
    'h1',                                                 // last DOM resort
  ];

  const DESCRIPTION_SELECTORS = [
    'div.p-about',                                        // Salla / mokab.com
    '[itemprop="description"]',                           // Schema.org microdata
    '.product-single__description',                       // Shopify
    '.product__description',                              // Shopify (Dawn)
    '.product-description',                               // generic
    '#product-description',
    '.woocommerce-product-details__short-description',    // WooCommerce
    '#tab-description',                                   // WooCommerce / generic tabs
    '.productView-description',                           // BigCommerce
    '#productDescription',                                // Amazon (legacy)
    '#productDescription_feature_div',                    // Amazon (newer)
    '#feature-bullets',                                   // Amazon bullet-list summary
    '#aplus, #aplus_feature_div',                         // Amazon enhanced content
    '[data-feature-name="featurebullets"]',               // Amazon feature flag
    '[data-feature-name="productDescription"]',
    '#desc_div, #vi-desc-maincntr',                       // eBay description container
    '[data-testid="product-description"]',
    '[data-product-description]',
    '.p-description',
    '.product-details-content',
    '.description-content',
    '.product-details__description',                      // Magento
    '.product.attribute.description',                     // Magento 2
    '.product-info__description',
    '.detail__description',
    '.std',                                               // OpenCart / older Magento
    '.pdp-product-description',                           // Noon / generic pdp
    '.pdp__description',
  ];

  const GALLERY_SELECTORS = [
    '.swiper-slide.magnify-wrapper img',                  // Salla / mokab primary
    '.homeslider__slide img',                             // Salla alternate
    '[class*="magnify-wrapper"] img',
    '.p-gallery img',                                     // Salla
    '.product-gallery img',                               // generic
    '.product-images img',
    '.product__media img',                                // Shopify (Dawn)
    '.product__photo img',                                // Shopify
    '.product-single__media img',                         // Shopify (Debut)
    '.product-single__photo img',
    '.woocommerce-product-gallery img',                   // WooCommerce
    '.woocommerce-product-gallery__image img',
    '.fotorama__img',                                     // Magento
    '.gallery-image-container img',                       // Magento
    '.MagicSlideshow img',                                // BigCommerce (legacy)
    '.productView-image img',                             // BigCommerce
    '#product-image-magnify img',
    '[data-product-image]',
    '[data-zoom-image-url]',
    '[data-zoom-target]',
    '[data-image-large]',
    '.media-gallery img',
    '.product-gallery__image img',
    '.detail__main img',
    // Amazon
    '#landingImage',                         // Amazon main product image
    '#imgTagWrapperId img',                  // Amazon main image wrapper
    '#imgBlkFront',                          // Amazon book cover variant
    '#altImages img',                        // Amazon alt-angle thumbnails
    '.imageThumbnail img',
    '.a-button-thumbnail img',
    '#main-image-container img',
  ];

  // Visible price boxes — only consulted when the page has no structured price
  // data (Amazon publishes none). Each must point at ONE price, not a list.
  // On Amazon, .a-text-price is the struck-through "List Price" in the same box.
  const PRICE_SELECTORS = [
    '#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen',   // Amazon (current layout)
    '#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen',
    '#apex_desktop .a-price:not(.a-text-price) .a-offscreen',
    '#priceblock_dealprice',                              // Amazon (legacy)
    '#priceblock_ourprice',
    '#price_inside_buybox',
  ];

  // Spec-table rows that may carry a labelled barcode, brand or model number
  // (Amazon "EAN" / "Brand" / "Item model number", Arabic stores "الباركود").
  // The label is checked before the value is used.
  const SPEC_ROW_SELECTORS = 'tr, #detailBullets_feature_div li';

  // Junk URL fragments we never want as a product image.
  // Lowercased before comparison; matches anywhere in the URL.
  const JUNK_URL_FRAGMENTS = [
    'logo','icon','avatar','favicon','sprite','brand','badge',
    'blank.','1x1','pixel.gif','tracking-pixel','placeholder','tracking','captcha','spinner',
    'loader.gif','loading.gif','rating-','star-rating','rating-star','check-','tick-','social-',
    'whatsapp','facebook','twitter','instagram','tiktok','pinterest','snapchat',
    'paypal','visa','mastercard','mada-','apple-pay','google-pay','stcpay',
    // Marketing tiles / promotional banners that often live alongside
    // product photos in the same CDN folder (Shopify, Jarir, etc.)
    'site_navigation','site-navigation','sale_nav','sale-nav','navigation_',
    'newarrivals','new-arrivals','new_arrivals','banner_','/banners/',
    'promo_','promotion_','marketing_','homepage_','category_tile',
    '_tile.','-tile.','_tile_','-tile-','_nav_','-nav-',
  ];

  // Lazy-load attributes — checked in priority order. First non-empty,
  // non-data-URL value wins. Order matters:
  //   1. Explicit high-resolution variants (zoom / large) — best quality
  //   2. Responsive sets (srcset, data-srcset) — pick highest descriptor
  //   3. Lazy-load placeholders (data-src etc) — what the gallery will load
  //   4. Plain src — last resort, often a low-res thumbnail
  const LAZY_ATTRS = [
    'data-zoom-image','data-zoom-image-url',
    'data-old-hires',                                   // Amazon main image attr
    'data-large','data-large_image','data-image-large','data-image_large',
    'data-original','data-full','data-hi-res','data-image',
    'srcset','data-srcset',
    'data-src','data-lazy','data-lazy-src','data-original-src','data-defer-src',
    'data-img','data-img-src','data-thumb',
    'src',
  ];

  // ── Helpers ───────────────────────────────────────────────────────────────────

  // Decode HTML entities that sometimes leak into URLs. JSON-LD scripts are
  // raw text — JSON.parse won't decode `&amp;` even though it's almost always
  // wrong inside a URL. Without this, the same image at different priorities
  // dedupes as two distinct URLs (one with `&amp;`, one with `&`).
  function decodeUrlEntities(s) {
    return s
      .replace(/&amp;/gi,  '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#x27;/gi, "'")
      .replace(/&#39;/gi,  "'")
      .replace(/&lt;/gi,   '<')
      .replace(/&gt;/gi,   '>');
  }

  // Resolve a possibly-relative URL against the current page; strict about
  // non-image URIs.
  function toAbs(url) {
    if (!url) return null;
    if (url.startsWith('data:') || url.startsWith('blob:')) return null;
    const cleaned = decodeUrlEntities(url.trim());
    try { return new URL(cleaned, location.href).href; } catch { return null; }
  }

  // Every Product-like object in the page's JSON-LD. Recurses into @graph;
  // accepts Product, ItemPage, ProductGroup and skips Organization (some
  // stores misuse it for the brand logo).
  function jsonLdProducts() {
    const items = [];
    document.querySelectorAll('script[type="application/ld+json"]').forEach(s => {
      try {
        const parsed = JSON.parse(s.textContent);
        const queue  = Array.isArray(parsed) ? [...parsed] : [parsed];
        while (queue.length) {
          const item = queue.shift();
          if (!item || typeof item !== 'object') continue;
          if (Array.isArray(item['@graph'])) queue.push(...item['@graph']);
          const type = [].concat(item['@type'] ?? []).join(',');
          if (/Product|ItemPage|ProductGroup/i.test(type)) items.push(item);
        }
      } catch { /* malformed JSON-LD */ }
    });
    return items;
  }

  // Pick the highest-resolution candidate from a srcset attribute.
  // srcset format: "url1 1x, url2 2x" or "url1 100w, url2 800w".
  function pickFromSrcset(srcset) {
    if (!srcset) return null;
    const candidates = srcset.split(',').map(part => {
      const tokens = part.trim().split(/\s+/);
      const url    = tokens[0];
      const desc   = tokens[1] || '1x';
      const num    = parseFloat(desc) || 1;
      return { url, num };
    }).filter(c => c.url);
    candidates.sort((a, b) => b.num - a.num);
    return candidates[0]?.url ?? null;
  }

  // Amazon-specific: <img> elements carry a JSON map of available sizes:
  //   data-a-dynamic-image='{"https://.../foo.jpg":[w,h], "https://.../foo2.jpg":[w,h]}'
  // Pick the URL with the largest area. This is the only way to recover the
  // hi-res versions from Amazon thumbnails, which only display at 40px.
  function pickFromAmazonDynamic(img) {
    const raw = img.getAttribute?.('data-a-dynamic-image');
    if (!raw) return null;
    try {
      const map = JSON.parse(raw);
      let bestUrl = null, bestArea = 0;
      for (const url in map) {
        const dims = map[url];
        const area = (dims?.[0] || 0) * (dims?.[1] || 0);
        if (area > bestArea) { bestUrl = url; bestArea = area; }
      }
      return bestUrl;
    } catch { return null; }
  }

  // Returns the best available image URL from an <img> element. Walks all known
  // lazy-load attributes, picks highest-res from srcset, and looks at adjacent
  // <source> elements when the <img> is inside a <picture>.
  function resolveImgSrc(img) {
    // 1. Check <picture><source srcset> siblings (modern responsive images)
    const picture = img.closest('picture');
    if (picture) {
      const sources = picture.querySelectorAll('source[srcset]');
      for (const s of sources) {
        const fromSet = pickFromSrcset(s.getAttribute('srcset'));
        const abs     = toAbs(fromSet);
        if (abs) return abs;
      }
    }

    // 1.5. Amazon's data-a-dynamic-image JSON — highest-quality variant of the
    // *same* image angle. Skipped silently on non-Amazon sites where the attr
    // doesn't exist.
    const amazonDyn = pickFromAmazonDynamic(img);
    if (amazonDyn) {
      const abs = toAbs(amazonDyn);
      if (abs) return abs;
    }

    // 2. Walk known lazy-load attributes (srcset variants are parsed for
    //    highest descriptor; everything else is treated as a single URL)
    for (const attr of LAZY_ATTRS) {
      const val = img.getAttribute(attr);
      if (!val) continue;
      const candidate = attr.endsWith('srcset') ? pickFromSrcset(val) : val;
      const abs = toAbs(candidate);
      if (abs) return abs;
    }
    return null;
  }

  // Returns the displayed/intrinsic size of an image, falling back to the
  // width/height attributes when the image hasn't loaded yet (lazy-load).
  function imgSize(img) {
    const w = img.naturalWidth  || img.width
            || parseInt(img.getAttribute('width'),  10)
            || parseInt(img.getAttribute('data-width'), 10) || 0;
    const h = img.naturalHeight || img.height
            || parseInt(img.getAttribute('height'), 10)
            || parseInt(img.getAttribute('data-height'), 10) || 0;
    return { w, h };
  }

  // Why whole words for plain fragments? Matching anywhere threw away real
  // products: "silicone-case.jpg" contains "icon", "brandy-glass" contains
  // "brand". A plain word must stand between separators (/ _ - . ? = etc.);
  // fragments that already carry a separator ('blank.', 'banner_') still
  // match as substrings.
  function isJunkMatch(lowerUrl, frag) {
    if (!/^[a-z0-9]+$/.test(frag)) return lowerUrl.includes(frag);
    return new RegExp(`(^|[^a-z0-9])${frag}([^a-z0-9]|$)`).test(lowerUrl);
  }

  // Returns false for SVGs, logos, tracking pixels, and anything that doesn't
  // look like a real image URL.
  function isProductImage(url) {
    if (!url || url.startsWith('data:') || url.startsWith('blob:')) return false;
    if (/\.svg(\?|$|#)/i.test(url)) return false;
    const lower = url.toLowerCase();
    if (JUNK_URL_FRAGMENTS.some(frag => isJunkMatch(lower, frag))) return false;
    // URL must either have a recognised image extension OR an image CDN pattern
    const hasExt = /\.(jpe?g|png|webp|gif|avif|bmp)(\?|$|#|-)/i.test(url);
    const hasCdn = /cdn[.\-/]|images?[.\-/]|img[.\-/]|media[.\-/]|assets?[.\-/]|content[.\-/]|photos?[.\-/]/i.test(url);
    return hasExt || hasCdn;
  }

  // Walks up to 10 ancestor elements looking for junk containers (nav, footer,
  // related-product carousels, "you may also like" sections, etc.).
  function isInJunkArea(el) {
    let node = el.parentElement;
    for (let depth = 0; depth < 10 && node; depth++) {
      const className = typeof node.className === 'string' ? node.className : '';
      const sig = `${className} ${node.id ?? ''}`.toLowerCase();
      if (/\bnav\b|header|footer|related|recommend|similar|upsell|cross-?sell|cart|wishlist|review|comment|you-?may|may-?also|frequently|bundle|complementary|tile_|tile-|drawer|menu/.test(sig)) return true;
      if (/^(NAV|HEADER|FOOTER|ASIDE)$/.test(node.tagName)) return true;
      node = node.parentElement;
    }
    return false;
  }

  // Universal "this image belongs to a *different* product" check.
  // Many sites (Carrefour, Lulu, generic catalogues) render related-product
  // tiles using the same gallery selectors as the main product. The strongest
  // signal we can get without site-specific selectors is: the image is wrapped
  // in an <a href> that points to a different product page than the one we're on.
  function pointsToOtherProduct(img) {
    const a = img.closest?.('a[href]');
    if (!a) return false;
    const href = a.getAttribute('href');
    if (!href || href === '#' || href.startsWith('javascript:')) return false;
    try {
      const linkUrl = new URL(href, location.href);
      if (linkUrl.pathname === location.pathname) return false; // same page
      // A link to an image file is a zoom / lightbox link to the full-size
      // photo (WooCommerce wraps every gallery image this way), not a
      // different product.
      if (/\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i.test(linkUrl.pathname)) return false;
      // Heuristic: pathname looks like a product URL pattern, and is different
      // from the current pathname → it's a recommendation tile.
      if (/\/(p|product|products|item|items|dp|i)\/[^/]+/i.test(linkUrl.pathname)) return true;
      if (linkUrl.pathname.endsWith('.html') && linkUrl.pathname !== location.pathname) return true;
      // Default: cross-page links to anything other than our page are suspect.
      return linkUrl.hostname === location.hostname && linkUrl.pathname.length > 5;
    } catch { return false; }
  }

  // Gets visible text from an element. .innerText requires a layout pass (fails
  // in headless environments); .textContent is always available as a fallback.
  function getText(el) {
    return el ? (el.innerText || el.textContent || '').trim() : '';
  }

  // Strip a trailing " - Site Name" / " | Site Name" / " :: Site Name" suffix.
  //
  // Why only when the tail names the store? Cutting any last " - part" ate
  // real title parts: "iPhone 13 - 256GB" lost its capacity and Salla titles
  // ("brand - type - colour") lost the colour. The store name comes from
  // og:site_name / application-name or the domain ("mokab" for mokab.com).
  // document.title is the one source that nearly always ends in the store
  // name, so it alone keeps the general rule (`generic`), still capped so
  // at least 40% of the title survives.
  function siteNames() {
    const metas = ['meta[property="og:site_name"]', 'meta[name="application-name"]']
      .map(sel => document.querySelector(sel)?.content?.trim().toLowerCase())
      .filter(Boolean);
    const host = location.hostname.replace(/^www\./, '').split('.')[0].toLowerCase();
    return [...metas, host].filter(n => n.length >= 2);
  }

  function stripSiteSuffix(t, { generic = false } = {}) {
    if (!t) return '';
    const original = t.trim();
    const m = original.match(/^(.*?)\s*[-|–—:]+\s*([^-|–—:]{2,60})\s*$/);
    if (!m || m[1].trim().length < 3) return original;
    const tail = m[2].trim().toLowerCase();
    const namesStore = siteNames().some(n => tail.includes(n) || n.includes(tail));
    if (namesStore || (generic && m[1].trim().length >= original.length * 0.4)) return m[1].trim();
    return original;
  }

  // ── 1. TITLE ──────────────────────────────────────────────────────────────────
  function extractTitle() {
    for (const sel of TITLE_SELECTORS) {
      try {
        const t = getText(document.querySelector(sel));
        if (t?.length > 2) return stripSiteSuffix(t);
      } catch { /* selector unsupported */ }
    }
    const og = document.querySelector('meta[property="og:title"]')?.content?.trim();
    if (og?.length > 2) return stripSiteSuffix(og);
    const tw = document.querySelector('meta[name="twitter:title"]')?.content?.trim();
    if (tw?.length > 2) return stripSiteSuffix(tw);
    return stripSiteSuffix(document.title, { generic: true });
  }

  // ── 2. DESCRIPTION ────────────────────────────────────────────────────────────
  function extractDescription() {
    for (const sel of DESCRIPTION_SELECTORS) {
      const el = document.querySelector(sel);
      if (!el) continue;

      // Clone so we don't mutate the live DOM
      const clone = el.cloneNode(true);
      clone.querySelectorAll('script,style,iframe,noscript,button,form,input,select,textarea,object,embed').forEach(n => n.remove());
      // Why strip attributes too? This HTML is later pasted into the Salla
      // admin, where an inline handler (<img onerror=…>) or a javascript: link
      // copied from a hostile page would run in the merchant's session.
      clone.querySelectorAll('*').forEach(n => {
        for (const { name, value } of [...n.attributes]) {
          if (/^on/i.test(name) || /^\s*javascript:/i.test(value)) n.removeAttribute(name);
        }
      });

      // Resolve lazy-loaded images inside the description
      clone.querySelectorAll('img').forEach(img => {
        const src = resolveImgSrc(img);
        if (src) img.setAttribute('src', src);
      });

      // Measure text length (not HTML length) — avoids rejecting short-markup
      // descriptions like <p>سلك راف</p> which has only 8 real characters.
      const textLen = (clone.textContent ?? clone.innerText ?? '').trim().length;
      if (textLen > 5) return clone.innerHTML.trim();
    }

    // Last-resort fallbacks: structured meta tags. Wrapped in <p> so the
    // downstream Quill paste preserves it as a paragraph.
    const og = document.querySelector('meta[property="og:description"]')?.content?.trim();
    if (og?.length > 5) return `<p>${escapeHtml(og)}</p>`;
    const md = document.querySelector('meta[name="description"]')?.content?.trim();
    if (md?.length > 5) return `<p>${escapeHtml(md)}</p>`;
    return '';
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[c]);
  }

  // ── 3. IMAGES ─────────────────────────────────────────────────────────────────

  // Compute a normalised dedup key for an image URL. Reduces:
  //   Salla    : <uuid>-500x500-<name>.jpg        → /salla-<name>.jpg
  //   Shopify  : _500x500.jpg / _500x.jpg / _x500 → -NORM.jpg
  //   WC/Magento: -500x500.jpg                    → -NORM.jpg
  //   Amazon   : ._AC_SX425_.jpg / ._AC_UL232_…   → .NORM.jpg
  //   eBay     : /s-l1600.jpg / /s-l400.jpg       → /s-NORM.jpg
  //   Jarir/CF : /cdn-cgi/image/…/<orig>          → <orig>
  //   Generic  : ?w=500 / ?width=500 / ?size=…    → query-stripped
  // and canonicalises Amazon / eBay multi-host CDNs so the same image at
  // different hostnames maps to a single base.
  function computeImageBase(url) {
    let base;
    try { base = decodeURIComponent(url); } catch { base = url; }
    base = base
      .replace(/^https?:\/\/[^/]+\/cdn-cgi\/image\/[^/]+\//i, '')
      // Why key Salla on the trailing name? Salla gives every size its own
      // UUID prefix and keeps only the original upload's name in common:
      //   <uuid-A>-1000x1000-<name>.png  vs  <uuid-B>-500x500-<name>.png
      // Without this the 500 px copy in og:image (and the sticky price bar)
      // counts as an extra photo. Sizes can be fractional (1000x683.59375).
      .replace(/\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-\d+(?:\.\d+)?x\d+(?:\.\d+)?-([A-Za-z0-9]+)(\.[a-z]+)/gi, '/salla-$1$2')
      .replace(/-\d+x\d+-[A-Za-z0-9]+(\.[a-z]+|$)/gi, '-NORM$1')
      .replace(/[_-]\d+x\d*(\.[a-z]+)/gi, '-NORM$1')
      .replace(/[_-]x\d+(\.[a-z]+)/gi, '-NORM$1')
      .replace(/\._AC_[^.]*?_\.([a-z]+)/gi, '.NORM.$1')
      .replace(/\/s-l\d+(?:-\d+)?(\.[a-z]+)/gi, '/s-NORM$1')
      .replace(/^https?:\/\/[^/]*media-amazon\.com/i,            'amazon-cdn:')
      .replace(/^https?:\/\/[^/]*images-amazon\.com/i,           'amazon-cdn:')
      .replace(/^https?:\/\/images-[a-z]+\.ssl-images-amazon\.com/i, 'amazon-cdn:')
      .replace(/^https?:\/\/[^/]*ebayimg\.com/i,                 'ebay-cdn:');
    // Final Amazon dedup: collapse any /images/I/<ID>.<anything>.<ext> down
    // to /images/I/<ID> so that the bare hi-res URL and any sized variant
    // (._AC_US40_, ._SX425_, etc.) of the same image map to one key.
    if (base.startsWith('amazon-cdn:/images/I/')) {
      const idMatch = base.match(/^amazon-cdn:\/images\/I\/([A-Za-z0-9+\-_]+)/);
      if (idMatch) base = `amazon-cdn:/images/I/${idMatch[1]}`;
    }
    try {
      const u = new URL(base, location.href);
      // Drop CDN sizing / format / cache-buster parameters used by the major
      // platforms we've observed in the wild. New CDN? Add its size param here.
      [
        'w','width','h','height','size','quality','q','format','fit','crop',
        'sw','sh','v','version','dpi','dpr','auto',
        'im',                                     // Carrefour / MAF (?im=Resize=376)
        'resize','scale','rs','f',                // generic image servers
        'wid','hei',                              // Magento legacy
        '$listing-product-2x$', 'locale',         // Extra/aurora style
      ].forEach(p => u.searchParams.delete(p));
      base = u.href;
    } catch { /* base may not be parseable after substitution */ }
    return base;
  }

  // Quality score for two URLs that share the same dedup base. Higher wins.
  // Prefer non-proxied originals (Jarir cdn-cgi/image, Cloudflare /cdn-cgi/),
  // prefer Amazon "bare" URLs (no size suffix = full-size original) over
  // Amazon size-variant URLs, and prefer larger explicit dimensions in the URL.
  function urlQuality(url) {
    let score = 0;
    if (!/\/cdn-cgi\//i.test(url)) score += 10;
    // Amazon: an /images/I/<ID>.jpg URL with no "._AC_..._" or "._S..._"
    // segment is the original full-size image. Score it well above sized
    // variants like ._AC_US40_, ._AC_SX425_, ._AC_SL1500_ etc.
    if (/\/images\/I\/[A-Za-z0-9+\-_]+\.(?:jpe?g|png|webp)$/i.test(url) &&
        !/\._(?:AC|S[XYL]|SR|SS|UF|UL|US|AA)_/i.test(url)) {
      score += 50;
    }
    const sizeMatch = url.match(/[_-](\d{2,4})x\d*[._-]/i) ?? url.match(/[wh]idth=(\d{2,4})/i);
    if (sizeMatch) score += Math.min(parseInt(sizeMatch[1], 10), 2000) / 100;
    return score;
  }

  function extractImages(limit) {
    const seen     = new Set();   // exact URL dedup
    const baseToIdx = new Map();  // dedup base → index in results (for upgrades)
    const results   = [];         // { url, priority }

    function add(url, priority) {
      if (!url || seen.has(url) || !isProductImage(url)) return;
      const base = computeImageBase(url);
      const existingIdx = baseToIdx.get(base);
      if (existingIdx !== undefined) {
        // Same image already collected — upgrade the URL if this candidate is
        // higher quality (prefers original over CDN proxy / larger over thumb).
        const existing = results[existingIdx];
        if (urlQuality(url) > urlQuality(existing.url)) {
          existing.url = url;
          if (priority > existing.priority) existing.priority = priority;
        }
        seen.add(url);
        return;
      }
      seen.add(url);
      baseToIdx.set(base, results.length);
      results.push({ url, priority });
    }

    // A. Product gallery (highest priority — these are always the main images)
    for (const sel of GALLERY_SELECTORS) {
      let nodes;
      try { nodes = document.querySelectorAll(sel); } catch { continue; }
      nodes.forEach(node => {
        // Some selectors hit non-<img> elements (e.g. [data-zoom-image-url])
        const img = node.tagName === 'IMG' ? node : node.querySelector?.('img') ?? node;
        // Skip thumbnail row re-renders (same swiper images at smaller size)
        if (img.className?.includes?.('object-cover') && img.className?.includes?.('rounded')) return;
        // Even gallery selectors can match recommendation carousels on some
        // sites (Allbirds shows "You may also like" inside .product__media,
        // Carrefour renders "frequently bought together" tiles with the same
        // structure). Junk-area check + cross-product-link check filter these.
        if (isInJunkArea(img))     return;
        if (pointsToOtherProduct(img)) return;
        const url = img.tagName === 'IMG'
          ? resolveImgSrc(img)
          : toAbs(node.getAttribute('data-zoom-image-url') || node.getAttribute('data-image-large') || node.getAttribute('data-zoom-target'));
        if (url) add(url, 90);
      });
    }
    const galleryCount = results.length;

    // B. JSON-LD structured data (most semantically correct source)
    jsonLdProducts().forEach(item => {
      [].concat(item.image ?? []).forEach((img, i) => {
        const raw = typeof img === 'string' ? img : (img?.url ?? img?.contentUrl ?? '');
        const abs = toAbs(raw);
        if (abs) add(abs, 100 - i);
      });
      // Some stores nest images inside Offer.image
      [].concat(item.offers ?? []).forEach(offer => {
        [].concat(offer?.image ?? []).forEach((img, i) => {
          const raw = typeof img === 'string' ? img : (img?.url ?? img?.contentUrl ?? '');
          const abs = toAbs(raw);
          if (abs) add(abs, 80 - i);
        });
      });
    });

    // C. Schema.org microdata (itemprop="image")
    document.querySelectorAll('[itemprop="image"]').forEach(el => {
      const url = el.tagName === 'IMG'
        ? resolveImgSrc(el)
        : toAbs(el.getAttribute('content') || el.getAttribute('href'));
      if (url) add(url, 75);
    });

    // C2. Amazon-specific: the full image gallery (all alt-angle URLs at every
    // available size) is embedded as a JSON blob inside one or more <script>
    // tags — typically as `colorImages` / `ImageBlockATF` data. The thumbnails
    // shown initially are 40 px so the regular DOM walk drops them; this scan
    // is the only way to recover the hi-res variants without simulating clicks.
    //
    // Both raw HTML (`media-amazon.com/images/I/...`) and JSON-encoded
    // (`media-amazon.com\/images\/I\/...`) forms are matched. The `\/` escapes
    // are common because Amazon serializes the ImageBlock data via JSON.
    // Amazon-specific extraction. Amazon's image gallery is a JS-driven mess:
    //   - <#landingImage> mutates as you hover/click thumbnails
    //   - Alt-angle thumbnails are 40 px (filtered as too-small)
    //   - The full ImageBlock data lives in JS state, sometimes serialised
    //     into <script> bodies with `\/`-escaped slashes
    //   - URLs appear in src, data-src, srcset, data-a-dynamic-image, plus
    //     embedded inside JSON in <script> and HTML attributes
    //
    // Strategy: don't try to enumerate every container. Just walk the entire
    // document HTML, regex out every "/images/I/<ID>..." occurrence, extract
    // the image ID, and synthesize the bare hi-res URL. Amazon serves the
    // bare URL (no _AC_*_ suffix) as the original full-size photo from any
    // CDN host. Dedup by image ID handles all the size/host variants.
    if (/amazon\./i.test(location.hostname)) {
      // Scope the scan to Amazon's main image-block container so we don't
      // pick up image IDs from color-variant swatches, related products,
      // sponsored carousels, "frequently bought together", etc. The full
      // alt-angle gallery (the only set we want) lives entirely within
      // #imageBlock or its newer variants. If none exist (rare layout
      // edge case), fall back to whole-document.
      const imageBlock =
          document.querySelector('#imageBlock_feature_div')
       ?? document.querySelector('#imageBlockNew_feature_div')
       ?? document.querySelector('#imageBlock')
       ?? document.querySelector('#booksImageBlock_feature_div')
       ?? document.querySelector('#main-image-container')
       ?? document.documentElement;
      const raw  = imageBlock.outerHTML.replace(/\\\//g, '/');
      const re   = /https?:\/\/([a-z0-9.-]*amazon[a-z0-9.-]*)\/images\/I\/([A-Za-z0-9+\-_]+)/gi;
      const seen = new Set();
      let added  = 0;
      let m;
      while ((m = re.exec(raw)) !== null) {
        const host = m[1];
        const id   = m[2];
        if (seen.has(id)) continue;
        seen.add(id);
        add(`https://${host}/images/I/${id}.jpg`, 95);
        added++;
      }
      console.info(`[ProductCopier] Amazon: scanned ${seen.size} unique image IDs from ${imageBlock === document.documentElement ? 'WHOLE DOC (no #imageBlock)' : '#' + imageBlock.id}, added ${added}`);

      // Also pick up data-a-dynamic-image (largest variant per element) and
      // data-old-hires — these surface even if the URL never appears in src.
      document.querySelectorAll('img[data-a-dynamic-image]').forEach(img => {
        const u = pickFromAmazonDynamic(img);
        if (u) { const abs = toAbs(u); if (abs) add(abs, 92); }
      });
      document.querySelectorAll('img[data-old-hires]').forEach(img => {
        const abs = toAbs(img.getAttribute('data-old-hires'));
        if (abs) add(abs, 92);
      });
    }

    // Gallery / JSON-LD / microdata / Amazon are the page's real photo set.
    // Once they've produced anything, og:image is just a resized share copy
    // of the cover (Salla: 500x500) and must not be added as another photo.
    const foundGallery = results.length > 0;

    // D. Description images (bundle products often use these as main visuals)
    // Reuses DESCRIPTION_SELECTORS so we never have a hard-coded duplicate.
    let descEl = null;
    for (const sel of DESCRIPTION_SELECTORS) {
      descEl = document.querySelector(sel);
      if (descEl) break;
    }
    if (descEl) {
      descEl.querySelectorAll('img').forEach(img => {
        if (pointsToOtherProduct(img)) return;
        const url = resolveImgSrc(img);
        const { w, h } = imgSize(img);
        // Larger description images are likely product visuals; smaller are icons
        if (url) add(url, (w >= 300 || h >= 300) ? 55 : 30);
      });
    }

    // E. Full-page fallback (only when no gallery selector matched and the
    // other sources gave fewer than 3 images)
    // Many sites (Carrefour Tailwind UI, custom React stores) don't match any
    // of our gallery selectors, so this branch carries the load. We must apply
    // BOTH filters here — junk-area for nav/footer, and other-product for
    // recommendation tiles.
    // Why not when the gallery matched? Then the gallery IS the photo set, even
    // if it's 1–2 photos; scanning the page only adds payment logos, the store
    // logo and the 500 px cover copy from Salla's sticky price bar.
    if (galleryCount === 0 && results.length < 3) {
      document.querySelectorAll('img').forEach(img => {
        const { w, h } = imgSize(img);
        if ((w && w < 200) || (h && h < 200)) return;
        if (isInJunkArea(img))         return;
        if (pointsToOtherProduct(img)) return;
        const url = resolveImgSrc(img);
        if (url) add(url, 20);
      });
    }

    // F. Open Graph / Twitter meta tags (last resort, see foundGallery)
    if (!foundGallery) {
      document.querySelectorAll('meta[property="og:image"], meta[property="og:image:url"], meta[property="og:image:secure_url"]').forEach((m, i) => {
        const abs = toAbs(m.content);
        if (abs) add(abs, 15 - i);
      });
      const tw = document.querySelector('meta[name="twitter:image"]');
      if (tw) {
        const abs = toAbs(tw.content);
        if (abs) add(abs, 10);
      }
    }

    results.sort((a, b) => b.priority - a.priority);
    return results.slice(0, limit).map(r => r.url);
  }

  // ── Price + barcode ──────────────────────────────────────────────────────────
  // Why structured data first? Stores publish the selling price and the GTIN
  // in JSON-LD / microdata / meta tags for Google Shopping, so they're
  // machine-readable and theme-independent. Visible text is only a fallback,
  // because themes print "was" prices, instalment amounts and bundle prices
  // right next to the real one.

  // Arabic-Indic (٠-٩) and Persian (۰-۹) digits → ASCII. Both blocks start at
  // a code point ending in 0, so the low 4 bits are the digit's value.
  function toAsciiDigits(s) {
    return String(s).replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 0x0F));
  }

  // "SAR 1,299.00" / "١٬٢٩٩٫٥٠ ر.س" / 1299 → "1299" / "1299.5"; junk → null.
  //
  // `visible` is for prices read off the page rather than structured data.
  // Schema.org always uses a decimal dot, but shop themes write "1.299" for
  // 1299 (dot as thousands mark) — except in the 3-decimal currencies
  // (KWD, BHD, OMR), where "1.299" really is 1.299. Spaces as thousands
  // marks ("1 299", incl. no-break and thin spaces) used to stop at "1".
  function parsePriceText(raw, { visible = false } = {}) {
    if (raw == null) return null;
    const s = toAsciiDigits(raw).replace(/٫/g, '.').replace(/٬/g, ',');
    let num = (s.match(/\d{1,3}(?:[ \u00A0\u202F]\d{3})+(?:[.,]\d+)?/) ?? s.match(/\d[\d.,]*/))?.[0]
      .replace(/[ \u00A0\u202F]/g, '').replace(/[.,]+$/, '');
    if (!num) return null;
    const threeDecimals = ['KWD', 'BHD', 'OMR'].includes(currencyFromText(s));
    if (visible && !threeDecimals && /^\d{1,3}\.\d{3}$/.test(num)) num = num.replace('.', '');
    const lastDot = num.lastIndexOf('.'), lastComma = num.lastIndexOf(',');
    if (lastDot >= 0 && lastComma >= 0) {
      // Both marks present: whichever comes last is the decimal point.
      num = lastDot > lastComma ? num.replace(/,/g, '') : num.replace(/\./g, '').replace(',', '.');
    } else if (lastComma >= 0) {
      // Comma only: "129,50" is a decimal, "1,299" a thousands separator.
      num = /^\d+,\d{1,2}$/.test(num) ? num.replace(',', '.') : num.replace(/,/g, '');
    } else if (num.split('.').length > 2) {
      num = num.replace(/\./g, '');                                   // "1.299.000"
    }
    const n = Number(num);
    // Three decimals, not two: KWD/BHD/OMR prices have fils (1.299 KWD).
    return Number.isFinite(n) && n > 0 ? String(Math.round(n * 1000) / 1000) : null;
  }

  // Currency from visible price text, for sources that don't state it as a code.
  const CURRENCY_HINTS = [
    [/SAR|ر\.?\s?س|ريال|﷼/, 'SAR'], [/AED|د\.?\s?إ|درهم/, 'AED'],
    [/KWD|د\.?\s?ك/, 'KWD'],        [/QAR|ر\.?\s?ق/, 'QAR'],
    [/BHD|د\.?\s?ب/, 'BHD'],        [/OMR|ر\.?\s?ع/, 'OMR'],
    [/EGP|ج\.?\s?م/, 'EGP'],        [/EUR|€/, 'EUR'],
    [/GBP|£/, 'GBP'],               [/USD|\$/, 'USD'],
  ];
  function currencyFromText(text = '') {
    return CURRENCY_HINTS.find(([re]) => re.test(text))?.[1] ?? null;
  }
  function currencyCode(c) {
    return typeof c === 'string' && /^[A-Za-z]{3}$/.test(c.trim()) ? c.trim().toUpperCase() : null;
  }

  // Product objects plus their ProductGroup variants: a group often carries
  // no offer of its own, only its variants do.
  function productsWithVariants() {
    return jsonLdProducts().flatMap(p => [p, ...[].concat(p.hasVariant ?? [])]);
  }

  // → { amount: '129', currency: 'SAR' | null } or null
  function extractPrice() {
    // A. JSON-LD Offer / AggregateOffer
    for (const product of productsWithVariants()) {
      for (const offer of [].concat(product?.offers ?? [])) {
        if (!offer || typeof offer !== 'object') continue;
        // priceSpecification can list both the list ("was") price and the
        // sale price; the sale price is what the shopper pays now.
        const specs  = [].concat(offer.priceSpecification ?? []);
        const spec   = specs.find(sp => !/ListPrice|StrikethroughPrice/i.test(sp?.priceType ?? '')) ?? specs[0];
        const amount = parsePriceText(offer.price ?? offer.lowPrice ?? spec?.price);
        if (amount) return { amount, currency: currencyCode(offer.priceCurrency ?? spec?.priceCurrency) };
      }
    }

    // B. Schema.org microdata
    const ip = document.querySelector('[itemprop="price"]');
    const ipAmount = parsePriceText(ip?.getAttribute('content') || ip?.textContent);
    if (ipAmount) {
      const ic = document.querySelector('[itemprop="priceCurrency"]');
      return {
        amount  : ipAmount,
        currency: currencyCode(ic?.getAttribute('content') || ic?.textContent) ?? currencyFromText(ip.textContent),
      };
    }

    // C. Open Graph product meta (Shopify, WooCommerce SEO plugins)
    const meta = n => document.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.content;
    const metaAmount = parsePriceText(meta('product:price:amount') || meta('og:price:amount'));
    if (metaAmount) {
      return { amount: metaAmount, currency: currencyCode(meta('product:price:currency') || meta('og:price:currency')) };
    }

    // D. Visible price box
    for (const sel of PRICE_SELECTORS) {
      const text   = document.querySelector(sel)?.textContent;
      const amount = parsePriceText(text, { visible: true });
      if (amount) return { amount, currency: currencyFromText(text) };
    }
    return null;
  }

  // GTIN check digit (mod 10, weights 3,1,3… from the right). Filters out the
  // internal SKUs and model numbers some stores put in their gtin fields.
  function validGtin(d) {
    if (!/^(\d{8}|\d{12,14})$/.test(d)) return false;
    let sum = 0;
    for (let i = d.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(d[i]) * w;
    return (10 - (sum % 10)) % 10 === Number(d.at(-1));
  }

  // First valid GTIN in a value that may hold several ("4006381333931, 4006…")
  // or a hyphenated ISBN ("978-3-16-148410-0").
  function pickGtin(raw) {
    if (raw == null || typeof raw === 'object') return null;
    // A barcode stored as a JSON number loses its leading zeros
    // (UPC 012345678905 → 12345678905); pad back to the GTIN lengths.
    if (typeof raw === 'number') {
      // Only codes that lost a few zeros (11+ digits left): padding a short
      // number like 123 can produce a valid-looking code by chance.
      const d = String(Math.trunc(raw));
      if (d.length < 11) return validGtin(d) ? d : null;
      return [d, d.padStart(12, '0'), d.padStart(13, '0'), d.padStart(14, '0')].find(validGtin) ?? null;
    }
    const tokens = toAsciiDigits(raw).replace(/(\d)-(?=\d)/g, '$1').match(/\d+/g) ?? [];
    return tokens.find(validGtin) ?? null;
  }

  const GTIN_KEYS = ['gtin13', 'gtin12', 'gtin14', 'gtin8', 'gtin', 'isbn'];

  // → validated GTIN / EAN / UPC string, or null
  function extractBarcode() {
    // A. JSON-LD: on the product, its offers, or its variants
    for (const product of productsWithVariants()) {
      for (const node of [product, ...[].concat(product?.offers ?? [])]) {
        for (const k of GTIN_KEYS) {
          const g = pickGtin(node?.[k]);
          if (g) return g;
        }
      }
    }

    // B. Schema.org microdata
    for (const k of GTIN_KEYS) {
      const el = document.querySelector(`[itemprop="${k}"]`);
      const g  = pickGtin(el?.getAttribute('content') || el?.textContent);
      if (g) return g;
    }

    // C. Labelled spec-table rows. Case-sensitive on purpose: /ean/i would
    // match "clean" or "Ocean".
    for (const row of document.querySelectorAll(SPEC_ROW_SELECTORS)) {
      const label = row.querySelector('th, .a-text-bold, td')?.textContent ?? '';
      if (!/\b(?:EAN|UPC|GTIN|ISBN-13)\b|باركود/.test(label)) continue;
      const g = pickGtin(row.textContent.replace(label, ''));
      if (g) return g;
    }

    // D. Salla stores put the barcode in the JSON-LD `sku`. Trusted only when
    // the whole SKU is a 12–14 digit code with a valid check digit, which an
    // internal SKU almost never is.
    for (const product of productsWithVariants()) {
      for (const node of [product, ...[].concat(product?.offers ?? [])]) {
        const sku = ['string', 'number'].includes(typeof node?.sku) ? toAsciiDigits(node.sku).trim() : '';
        if (/^\d{12,14}$/.test(sku) && validGtin(sku)) return sku;
      }
    }
    return null;
  }

  // Short labelled values (brand, model number). Amazon wraps its labels in
  // bidi marks and colons ("Item model number ‏ : ‎ AB-12"); anything long is
  // a sentence, not a value.
  function cleanSpecValue(raw) {
    if (raw == null || typeof raw === 'object') return null;
    const s = String(raw).replace(/[‎‏]/g, '').replace(/^[\s:：]+/, '').replace(/\s+/g, ' ').trim();
    return s && s.length <= 60 && !/^https?:/i.test(s) ? s : null;
  }

  // Value of the first spec row whose label matches `re`.
  function specRowValue(re) {
    for (const row of document.querySelectorAll(SPEC_ROW_SELECTORS)) {
      const label = row.querySelector('th, .a-text-bold, td')?.textContent ?? '';
      if (!re.test(label.replace(/[‎‏:]/g, '').trim())) continue;
      const value = cleanSpecValue(row.textContent.replace(label, ''));
      if (value) return value;
    }
    return null;
  }

  // → brand name or null. Paste only picks it when the Salla store already
  // has a brand with that name, so a store name posing as the brand (Shopify
  // puts the vendor here) is harmless.
  function extractBrand() {
    for (const product of jsonLdProducts()) {
      for (const b of [].concat(product?.brand ?? [])) {
        const name = cleanSpecValue(typeof b === 'object' ? b?.name : b);
        if (name) return name;
      }
    }
    const ip = document.querySelector('[itemprop="brand"]');
    const ipName = cleanSpecValue(ip?.getAttribute('content') || ip?.querySelector('[itemprop="name"]')?.textContent || ip?.textContent);
    if (ipName) return ipName;

    const meta = cleanSpecValue(document.querySelector('meta[property="product:brand"], meta[property="og:brand"]')?.content);
    if (meta) return meta;

    const row = specRowValue(/^(?:Brand|العلامة التجارية|الماركة)$/i);
    if (row) return row;

    // Amazon byline: "Visit the Sony Store" / "Brand: Sony" / «زيارة متجر Sony»
    const byline = document.querySelector('#bylineInfo')?.textContent.replace(/\s+/g, ' ').trim() ?? '';
    const m = byline.match(/^Visit the (.+?) Store$|^Brand: (.+)$|^زيارة متجر (.+)$|^العلامة التجارية: (.+)$/);
    return cleanSpecValue(m?.slice(1).find(Boolean));
  }

  // → manufacturer part / model number or null
  function extractMpn() {
    for (const product of productsWithVariants()) {
      for (const node of [product, ...[].concat(product?.offers ?? [])]) {
        const mpn = cleanSpecValue(['string', 'number'].includes(typeof node?.mpn) ? node.mpn : null);
        if (mpn) return mpn;
      }
    }
    const ip = document.querySelector('[itemprop="mpn"]');
    const ipMpn = cleanSpecValue(ip?.getAttribute('content') || ip?.textContent);
    if (ipMpn) return ipMpn;

    // Part-number rows first: on spec sheets like Newegg's, "Model" is often
    // a marketing name ("Samsung 990 PRO 2TB") and the MPN sits under
    // "Part Number" (MZ-V9P2T0B/AM).
    return specRowValue(/^(?:MPN|(?:Manufacturer )?Part Number|رقم القطعة)$/i)
        ?? specRowValue(/^(?:Item model number|Model number|Model|رقم موديل السلعة|رقم الموديل|الموديل)$/i);
  }

  // Shopify themes rarely put the barcode in JSON-LD, but every Shopify store
  // serves the product as JSON at /products/<handle>.js with a barcode per
  // variant. Async, so the popup awaits window.__copiedProductReady.
  async function shopifyBarcode() {
    const isShopify  = document.querySelector('link[href*="cdn.shopify.com"], script[src*="cdn.shopify.com"], meta[name="shopify-digital-wallet"]');
    const handlePath = location.pathname.match(/^(.*\/products\/[^/]+)/)?.[1];
    if (!isShopify || !handlePath) return null;
    try {
      const res = await fetch(`${handlePath}.js`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return null;
      const { variants = [] } = await res.json();
      // The variant in the URL (?variant=…) is the one on screen; otherwise
      // the first one in stock.
      const wanted = new URLSearchParams(location.search).get('variant');
      const v = variants.find(x => String(x.id) === wanted) ?? variants.find(x => x.available) ?? variants[0];
      return pickGtin(v?.barcode);
    } catch { return null; }
  }

  // ── Assemble ──────────────────────────────────────────────────────────────────
  const imgLimit = window.__copySettings?.imgLimit ?? 8;
  const title    = extractTitle();

  if (!title || title.length < 2) {
    window.__copiedProduct = null;
    window.__copiedProductReady = null;
    console.warn('[ProductCopier] No title found — may not be a product page');
    return;
  }

  window.__copiedProduct = {
    title,
    description : extractDescription(),
    images      : extractImages(imgLimit),
    price       : extractPrice(),
    barcode     : extractBarcode(),
    brand       : extractBrand(),
    mpn         : extractMpn(),
    sourceUrl   : location.href,
    extractedAt : new Date().toISOString(),
  };

  const product = window.__copiedProduct;
  window.__copiedProductReady = (product.barcode ? Promise.resolve(null) : shopifyBarcode())
    .then(code => {
      if (code) product.barcode = code;
      console.info(
        `[ProductCopier] ✅ "${title}" — ` +
        `${product.images.length} images, ` +
        `${product.description.length} desc chars, ` +
        `price ${product.price ? `${product.price.amount} ${product.price.currency ?? '?'}` : '—'}, ` +
        `barcode ${product.barcode ?? '—'}, ` +
        `brand ${product.brand ?? '—'}, mpn ${product.mpn ?? '—'}`
      );
    });
})();
