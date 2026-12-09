# Pilot · بيلوت — brand guide

**Pilot** (بيلوت) is the new name for the Product Copier → Salla extension.
It flies a product from any store into your Salla store: copied, rewritten in
your voice, with sharper photos.

---

## Logo

**The arrow.** One lime navigation arrow on a black app tile: the pointer a
pilot follows. Nothing else. It stays readable down to the 16 px toolbar icon.

| File (`brand/logo/`) | Use |
|---|---|
| `pilot-mark.svg` | Primary app tile. Extension icon, avatars, favicons. |
| `pilot-mark-flat.svg` | Lime arrow without the tile, on black/dark surfaces. |
| `pilot-mark-flat-dark.svg` | Black arrow without the tile, on lime or white. |
| `pilot-wordmark-en(-dark).svg` | "pilot" in Unbounded 800. Lime on dark, black on light. |
| `pilot-wordmark-ar(-dark).svg` | «بيلوت» in Alexandria 800. |
| `pilot-lockup-{dark,lime,light}.svg/.png` | Tile + both wordmarks, for headers, docs and slides. |
| `brand/icons/icon{16…1024}.png` | Ready-made PNG app icons. |

**Clear space:** half the tile's width on every side. **Minimum size:** 16 px
for the tile, 72 px wide for a lockup.

**Don't:** add pink or a second colour to the logo, put the lime arrow on white,
outline it, rotate it, or add a period after the wordmark (that's Biteora's signature).

---

## Colour

| Token | Hex | Role | Share |
|---|---|---|---|
| Black | `#111111` | Base surface, text on lime | ~60% |
| Lime | `#C9EF35` | Brand, logo, primary buttons, active states | ~35% |
| Hot Pink | `#FF2E93` | **Accent only:** small highlights such as the AI/upscale switches, "new" tags, alerts. Never in the logo. | ~5% |
| White | `#FFFFFF` | Text on black, light surfaces | neutral |
| Graphite | `#1E1E1E` | Raised cards on black | neutral |
| Smoke | `#8C8C8C` | Secondary text on black | neutral |

**Contrast (WCAG):** lime on black **14.3:1**, black on lime 14.3:1, pink on
black **5.4:1** (AA), black on pink 5.4:1. White on pink is 3.5:1, so use it only
for large bold text. **Never** use lime text on white (1.3:1) or pink text on lime (2.6:1).

---

## Type

| Family | Where | Weights |
|---|---|---|
| **Unbounded** | Latin wordmark and big English headlines only | 800, 500 |
| **Alexandria** | Arabic wordmark, all UI text (it covers Latin too) | 800 headings, 500 labels, 400 body |

Both are on Google Fonts under the SIL Open Font License. In the extension,
bundle subset `.woff2` files rather than loading them from Google.

---

## Voice

Short, energetic, Khaleeji-friendly Arabic. Talk about the result, not the
mechanics: «جاهز للصق» not «تمت معالجة البيانات».

---

## Rebuilding the assets

```bash
cd brand/source && npm install && node build-brand.mjs
```

The generator converts the font outlines to paths, so the SVGs render the same
everywhere. Colours and the arrow's geometry live at the top of `build-brand.mjs`.
