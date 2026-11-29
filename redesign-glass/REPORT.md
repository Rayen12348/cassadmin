# CassAdmin — Glass Redesign Report

**Date:** 29 November 2026
**Scope:** the CassAdmin web interface (`cassandra-admin/public/`). The backend (`server.js`), the Cassandra cluster, the PDF report and the screenshots folder were **not** touched.

---

## 1. Summary

The interface was rebuilt around a **glassmorphism** design: frosted, translucent panels floating over a softly moving aurora of colour. The colours come from the three cluster nodes (cyan N1, violet N2, amber N3).

| | Before | After |
|---|---|---|
| Surfaces | Opaque navy panels | Frosted glass (`backdrop-filter: blur(26px) saturate(170%)`) with a light rim along the top-left edge |
| Background | Flat navy with 2 faint gradients | Animated 5-colour aurora plus a fine grain texture |
| Layout | Sidebar and main area glued edge-to-edge | Separate floating panes with 14 px gutters and 26 px rounded corners |
| Top bar / CQL bar | Fixed strips | Floating glass bars; page content scrolls **under** them and is blurred |
| Headings | Inter | Plus Jakarta Sans (display font) with a subtle gradient fill |
| Tabs | Underline tabs | Frosted segmented control |
| Small screens | Not supported (fixed 280 px sidebar) | Stacked layout below 860 px |
| Accessibility | — | `prefers-reduced-motion` and `prefers-reduced-transparency` support, visible keyboard focus rings |

The app's behaviour is unchanged. Every CSS class the JavaScript generates is still styled: an automated check found **0 selectors dropped** between the old and new stylesheet.

### Before → after

![Dashboard](captures/compare-01-dashboard.png)
![Table browser](captures/compare-03-table-browse.png)
![Fault lab](captures/compare-09-lab.png)

Every screen is captured in `captures/before/` and `captures/after/` (same file names, so you can flip between them).

---

## 2. Files changed

| File | Change | Size |
|---|---|---|
| `public/styles.css` | **Rewritten**: the whole glass design system | 327 → ~490 lines |
| `public/index.html` | Added the *Plus Jakarta Sans* font and a `theme-color` meta tag | +1 line, 1 line edited |
| `public/js/ring.js` | Glass styling of the token ring, and **a bug fix** (§5) | ~10 lines |
| `public/js/app.js` | Scroll reset now targets the new scroll container | 1 line |
| `public/js/views/console.js` | Editor background was hard-coded opaque (`#070b17`); it now uses the glass code colour | 2 inline styles |

The originals of every changed file except `app.js` are saved in **`redesign-glass/original-files/`**. For `app.js`, the only change is the end of line 34 (shown in §6).

---

## 3. Design system (in detail)

### 3.1 Design tokens (`:root`)
The original variable names (`--panel`, `--panel2`, `--border`, `--bg2`, `--muted`…) were kept on purpose. The views use them in about 80 inline `style="…"` attributes. Changing what the variables contain, rather than their names, restyled all of those without editing any view.

- **Surfaces became translucent white:** `--panel: rgba(255,255,255,.045)`, `--panel2: .07`, `--panel3: .11`
- **Recessed areas** (inputs, table bodies): `--bg2: rgba(6,10,26,.42)`
- **New tokens:**
  - `--glass`: a 150° gradient from 10 % to 3.5 % white, the body of every pane
  - `--glass-strong`: a denser version for modals and toasts, so text stays readable over busy content
  - `--blur`: `blur(26px) saturate(170%)`. The saturation boost keeps the aurora's colours rich through the frost
  - `--hl`: `inset 0 1px 0 rgba(255,255,255,.16)`, the thin light line along the top edge of glass
  - `--code-bg`: dark translucent background for CQL blocks
  - `--display`: heading font
- **Node colours are unchanged** (`#4cc9f0`, `#9d7bff`, `#ffb547`), so the redesign stays consistent with the existing screenshots and the PDF report.

### 3.2 The backdrop
Glass only looks like glass when there is colour behind it to blur. So:

- **`body::before`**: five large radial gradients (cyan top-left, violet top-right, pink bottom-right, amber bottom-left, deep blue centre), blurred by 30 px. A 38-second `aurora` animation slowly drifts, rotates and scales them. Only `transform` is animated, so it runs on the GPU and costs almost nothing.
- **`body::after`**: an SVG `feTurbulence` noise texture at 7 % opacity in `overlay` mode. It prevents colour banding in the gradients and gives the surfaces a "frosted" grain.

### 3.3 Glass surfaces
One shared rule styles the sidebar, top bar, cards, CQL bar, modals, toasts and lab nodes. Each gets the `--glass` fill, a 1 px white border at 8 %, the backdrop blur, the top highlight and a soft two-layer shadow.

**Cards** also get a light rim, the signature of the design. A `::before` pseudo-element draws a 1 px gradient border, bright at the top-left and fading out, using the `mask-composite: exclude` technique. That makes the edge look like light catching the glass.

### 3.4 Layout: floating panes
- `.shell` is now padded by 14 px with 14 px gaps, so the sidebar and main area float as separate rounded panes (26 px radius).
- **One scroll container:** `.main` now scrolls, not `.view`. The top bar is `position: sticky; top: 0` and the CQL bar is `sticky; bottom: 0`. Page content therefore slides *under* both bars and shows through blurred, which is the real glass effect. Before, the bars sat outside the scrolling area and nothing ever passed behind them.

### 3.5 Components

| Component | Treatment |
|---|---|
| **Sidebar navigation** | Each icon sits in a small glass tile. The active item gets a cyan→violet tinted glass pill with a glow; its icon tile becomes a solid gradient. The journal counter badge is hidden while empty. |
| **Cluster status** | The "3/3 UP" counter is a coloured pill that follows the cluster state: **green** (all up), **amber** (degraded), **red** (down), using CSS `:has()` on the status dot. |
| **Keyspace tree** | Rounded hover states; the active table gets a cyan tint and its icon glows. |
| **Top bar** | Floating glass bar; the consistency picker is a nested glass pill. |
| **CQL bar** | Dark glass dock. The "CQL GÉNÉRÉ" label is a glowing cyan chip. When a new query arrives, the whole bar flashes a cyan glow (previously only the text flashed). |
| **Page headers** | The eyebrow label gets a glowing gradient line in front. `h1` is 32 px Plus Jakarta Sans with a white→lavender gradient. |
| **Stat tiles** | 38 px display numbers. The coloured glow blob is larger, blurred, and grows on hover; the tile lifts 2 px. |
| **Buttons** | Glass pills with their own small blur and top highlight; they lift 1 px on hover. **Primary** is a cyan→violet→purple gradient with a bright top edge and a coloured drop glow. **Danger** and **success** are tinted glass that glows on hover. |
| **Inputs / selects** | Recessed dark glass with an inner shadow. On focus they get a cyan border, a 4 px soft ring and an outer glow. Dropdown options get an opaque dark background so they stay legible. |
| **Tabs** | Rebuilt from underline tabs into a frosted **segmented control**. The active tab is a tinted glass pill. |
| **Data tables** | Translucent well. The sticky header row is itself frosted (`blur(16px)`), so rows blur as they scroll under it. Partition grouping still uses the amber left bar, now with a soft amber glow. |
| **CQL code blocks** | Dark translucent glass with an inner shadow for depth; the "Copier" button floats as a small glass chip. |
| **Token ring** | A blurred conic halo (cyan→violet→amber) glows behind the ring. The centre is now a glass disc (radial gradient plus a light rim), and the tick marks and outer dashed circle are translucent white. Arcs brighten on hover. |
| **Node cards** | The node colour washes in from the left. The left accent bar is now a glowing rounded light strip, and the "N1/N2/N3" tile has an inner highlight and a coloured halo. Down nodes get red hatching and a red strip. |
| **Fault lab** | Each server card has a coloured light cast from above. The N1/N2/N3 "orbs" are glass blocks with a top highlight, an inner shadow and a strong coloured halo. Matrix cells turn into **green or red tinted glass** after a test (before, only the small bulb changed). Bulbs are now glossy 3-D spheres. The QUORUM formula glows like a neon readout. |
| **Modals** | Background blurred by 10 px. The modal itself is denser glass, its header and footer are **sticky frosted bars** (long forms scroll under them), and it springs in with a slight scale-up. |
| **Toasts** | Dense glass with a glowing coloured strip on the left (green or red) and a springy entrance. They were moved up so they no longer cover the floating CQL bar. |
| **Callouts** | Tinted glass gradients (info cyan, warning amber, error red). |
| **Toggle switch** | Glossy white knob with a springy animation; it glows green when on. |
| **Loading skeleton** | Glass shimmer instead of a flat grey bar. |
| **History, trace, key designer, strategy cards, chips, dropzone** | Restyled with the same glass recipe; each colour-coded element (PK amber, clustering violet, static pink) now has a soft matching glow. |

### 3.6 Responsive (≤ 860 px), new
The original layout had a fixed 280 px sidebar and did not fit on a phone. Below 860 px:

- the panes stack;
- the page scrolls normally;
- the navigation becomes a horizontal scrolling row;
- the keyspace tree is hidden (keyspaces are still reachable from the dashboard);
- stats show 2 per row;
- forms go to a single column;
- the breadcrumb is truncated with "…".

See `captures/after/13-mobile.png`.

### 3.7 Accessibility and performance
- **`prefers-reduced-motion`**: disables the aurora drift, logo spin, pulses and transitions.
- **`prefers-reduced-transparency`**: switches to solid panels and dims the aurora.
- **`:focus-visible`**: a cyan focus ring for keyboard users. The old design had none apart from inputs.
- **Contrast:** body text `#f1f4ff` and muted text `#a3aed6` stay readable over the darkest *and* the brightest parts of the aurora. Modals and toasts use the denser `--glass-strong` because they sit over arbitrary content.
- **Performance:** the blur is applied only to the large panes (and lightly to buttons), not to rows, badges or cells. The animated background moves only by `transform`.

---

## 4. Font
`index.html` now also loads **Plus Jakarta Sans** (600/700/800) from Google Fonts, next to the existing Inter and JetBrains Mono. It is used for `h1`, `h2`, the brand name, stat numbers and key figures. If it fails to load (offline demo), the page falls back to Inter automatically.

---

## 5. Bug found and fixed: token ring

During testing, the token ring sometimes rendered **almost entirely in one colour**.

**Cause** (`ring.js`): each vnode arc is drawn from `previous token + 0.35°` to `this token − 0.35°`, to leave a small gap. When two consecutive tokens are less than 0.7° apart, the end angle lands *before* the start angle. The `arc()` helper then treats this as wrapping around (`a1 += 360`) and draws an arc of **~359°** over the whole ring. With 48 randomly placed vnodes, two of them landing that close is quite likely.

**Fix:** compute the real clockwise gap (`span`) between the two tokens and cap the padding at a quarter of it (`pad = min(0.35, span/4)`). The arc is now always drawn from `prev + pad` to `prev + span − pad`, which is never inverted. Tokens at exactly the same angle are skipped.

This affected the dashboard, the fault lab and the table *Distribution* tab, all of which use `ringSVG()`.

---

## 6. JavaScript changes (exact)

1. **`js/app.js` line 34**: `view.scrollTop = 0;` became
   `view.scrollTop = 0; $('.main').scrollTop = 0; window.scrollTo(0, 0);`
   This is needed because `.main` is now the scroll container (and on mobile, the window is). It was verified: scroll to 600 px, navigate, and the new page is back at 0.
2. **`js/views/console.js`**: the editor background `#070b17` → `var(--code-bg)`; the editor footer got a faint glass tint.
3. **`js/ring.js`**: the bug fix above, plus the SVG colours: translucent strokes, a `ringcore` radial gradient and `ringrim` gradient rim for the centre disc, and the display font for the "3/3" label.

---

## 7. How it was tested

The Cassandra image is not present locally and couldn't be pulled during this session (no network), so the cluster could not be started. Instead:

- **`tools/mock-server.mjs`** serves the real `public/` folder and imitates every API route the UI uses, with realistic data: 3 nodes × 16 vnodes, the 6 keyspaces, the `produits` table, history, lab results, and stopping or starting a node.
- **`tools/shoot.py`** (Playwright + Chromium) opens all 12 screens at 1440×900, clicks through the interactions, and also captures a full-page dashboard and a 420 px mobile view. It was run on the original design (`captures/before/`) and on the new one (`captures/after/`).
- Extra checks:
  - node-down state (`14-lab-node-down.png`, `15-dashboard-node-down.png`);
  - scroll reset when navigating;
  - JS syntax (`node --check`);
  - **0 browser console errors**;
  - **0 CSS selectors dropped** compared with the original.

To preview the UI without a cluster:
```bash
node redesign-glass/tools/mock-server.mjs "$PWD/cassandra-admin/public" 8099   # → http://localhost:8099
```

**Not yet tested:** a live run against the real Cassandra cluster. The API contract is unchanged, so nothing should differ, but give it one look when you next run `docker compose up -d` and `npm start`.

---

## 8. How to revert
```bash
cd cassandra-admin/public
cp ../../redesign-glass/original-files/styles.css  styles.css
cp ../../redesign-glass/original-files/index.html  index.html
cp ../../redesign-glass/original-files/js/views/console.js js/views/console.js
# ring.js: original in original-files/js/ring.js (it does not include the bug fix in §5)
# app.js:  the one-line change in §6 is harmless to keep
```

---

## 9. Folder contents
```
redesign-glass/
├── REPORT.md                 ← this file
├── captures/
│   ├── before/  (13 PNG)     ← original design
│   ├── after/   (16 PNG)     ← glass design (+ node-down states)
│   └── compare-*.png         ← side-by-side before | after
├── original-files/           ← untouched copies for rollback
└── tools/
    ├── mock-server.mjs       ← UI preview without Cassandra
    └── shoot.py              ← automated screenshots
```
