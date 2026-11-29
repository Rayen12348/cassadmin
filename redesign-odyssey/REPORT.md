# CassAdmin — "Odyssée" Redesign Report

**Date:** 29 November 2026 · **Replaces:** the glass design (kept in `glass-version-public/`)
**Brief:** Greek-pottery look with the feel of an epic film. Link the two Cassandras (the Trojan prophetess and the database), and add an Oracle panel, a vase image slot, and a switch to turn off the mythic subtitles. It should not look AI-generated.

![Dashboard](captures/01-dashboard.png)

---

## 1. Art direction

The page is built like an **Attic vase** rather than an "app".

| Element | Choice | Why |
|---|---|---|
| Ground | Papyrus `#ecdfc2` with real paper texture: SVG fractal noise plus large low-frequency stains, and a warm vignette | A flat beige looks generated; fibres and stains look like a material |
| Black glaze | `#1c1511` for the sidebar, hero, table headers, code and the CQL bar | The black body of a vase |
| Figures | Terracotta `#b5532b` / `#c8743f` drawn **on** the black | The *red-figure* technique: on black panels the ornament is terracotta |
| Accents | Ochre `#c3902f`, Aegean `#2e5f66`, olive (success), blood red (failure) | Mineral pigments only; no neon, no purple gradient |
| Type | **EB Garamond** (titles, numbers, Greek, italic subtitles), **Alegreya Sans** (UI), JetBrains Mono (data) | A real classical serif with polytonic Greek; humanist sans for the controls |
| Shapes | 2 px corners, double frame lines, rubber-stamp verdicts | Square frames like painted panels, not rounded "cards" |
| Ornament | **Greek-key bands** (sidebar, top bar, hero top and bottom, modal headers), a **wave frieze** at the bottom of the sidebar, double rule above the CQL bar | Hand-built tileable SVG patterns, not icon fonts |

What I deliberately avoided, so it doesn't read as AI: glows, glassmorphism, purple-blue gradients, emoji icons, pill buttons, and generic Inter.
- All **emoji were removed** from the views: 🔑→◆, 🗑→✕, 💡→☞, ⚡→**ϟ** (archaic Greek *koppa*, which looks like Zeus's thunderbolt), 📄→▤, ⏱→◷.
- ⚠ and ⚙ are now forced to render as text.

### Cinematic touches
- **Prologue / title card:**
  - When the app opens, a dark screen draws a Greek key and reveals **ΚΑΣΣΑΝΔΡΑ** from a blur.
  - Then comes the line *« J'ai vu tomber Ilion. Nul ne m'a crue. »*.
  - The whole card lifts like a curtain after 3.4 s. Click to skip it.
  - It plays once per browser session and never with *reduced motion*. See `captures/00-prologue.png`.
- **Film grain:** a moving grain layer at 9 % over the whole UI, like projected film.
- **The ship:** a small black-figure Greek galley (Odysseus's ship) sails slowly across the wave frieze at the bottom of the sidebar.

---

## 2. Everything in your spec

| Spec | Implemented |
|---|---|
| Pottery colours, key bands, classical serif | §1 |
| **ΚΑΣΣΑΝΔΡΑ above the logo** | Sidebar: letter-spaced terracotta Greek above the *CassAdmin* wordmark |
| **Mythic subtitle under each menu item** | Tableau de bord → *contempler Ilion* · Nouveau keyspace → *fonder une cité* · Labo de pannes → *prophétiser la chute* · Console CQL → *parler la langue des dieux* · Journal CQL → *la mémoire des aèdes*. Items are numbered **Α Β Γ Δ Ε** like the books of an epic |
| **Intro: Cassandra / the database** | Dashboard hero: *« Cassandre, fille de Priam, voyait l'avenir — et personne ne la croyait. Sa lointaine homonyme, Apache Cassandra, ne compte pas sur la foi : elle réplique chaque donnée trois fois… »* |
| **Ring labelled ΙΛΙΟΝ** | The ring centre reads ΙΛΙΟΝ / 3/3 / *nœuds debout*. The outer circle is now **crenellated walls**. A fallen node's ranges are hatched in blood red |
| **Nodes Α, Β, Γ** | `nodeLabel()` now returns Greek letters, so the change reaches every view: node cards, ring tooltips, the lab, traces and the distribution bars. Each node has its own pottery colour and is drawn as a **hoplite shield** |
| **Oracle panel** | New dashboard card; see §3 |
| **Vase image slot** | A **kylix tondo** (circular medallion with a tongue-pattern border) on the right of the hero; see §4 |
| **Subtitles can be switched off** | *Épithètes mythiques* switch at the bottom of the sidebar; see §5 |

Extra flourishes, all hidden when the subtitles are off:
- Greek captions on the stats: ΦΥΛΑΚΕΣ *les gardiens*, ΠΟΛΕΙΣ *les cités*, ΠΙΝΑΚΕΣ *les tablettes*, ΕΚΔΟΣΙΣ *l'édition*.
- Card subtitles: *— les murs d'Ilion*, *— les gardiens*, *— les cités*.
- A large faint Α Β Γ Δ behind each stat tile (this one stays on).

---

## 3. The Oracle (ΜΑΝΤΕΙΟΝ)
`js/views/dashboard.js` → `prophecy(cl, up, total)`

- **Inputs:** the consistency level selected in the top bar, and the number of live nodes.
- **When it updates:** every 3 s with each cluster poll, and immediately when you change the level.
- **What it shows:**
  - the three guardians Α Β Γ (a fallen one turns grey and tilts);
  - "QUORUM exige 2 / 3";
  - a **prophecy in Cassandra's voice**;
  - a stamped **ELLES PASSERONT** (olive) or **ELLES TOMBERONT** (blood red);
  - a strip with the verdict for ONE / QUORUM / LOCAL_QUORUM / ALL.
- **Rules:** ONE needs 1 replica; TWO, QUORUM and LOCAL_QUORUM need 2; ALL needs 3. This assumes RF 3, as on `labo_pannes` and the other user keyspaces.
- **Example** with one node down: QUORUM → *« 1 gardien gît déjà au pied des murs. Mais QUORUM se contente de 2 : tes requêtes passeront encore. »*; ALL → *« Je l'ai vu : 2 gardiens seulement veillent, et ALL en exige 3. Tes requêtes tomberont comme Troie est tombée — et tu ne me croiras pas. »* (`captures/15-dashboard-node-down.png`).

---

## 4. Image slot: how to add your vase
Drop a picture into **`cassandra-admin/public/img/`** named `cassandre.jpg` (or `.png`, `.webp`, or `cassandra.jpg`/`.png`) and reload the page. It is cropped into the medallion automatically.

Until then, the medallion shows a black-figure amphora drawn in SVG, with the instructions. `img/LISEZMOI.txt` repeats them.

A square or portrait detail of a red-figure painting works best, for example a museum photo of Cassandra at the Palladion.

---

## 5. The subtitles switch
- Any element with the class `.myth` is mythic flavour. The switch adds `body.no-myth`, which hides all of them at once.
- The choice is saved in `localStorage`, so it survives reloads.
- Test result: 15 visible, 0 after switching off, still 0 after a reload. See `captures/16-epithetes-off.png`.

---

## 6. Files changed

| File | Change |
|---|---|
| `public/styles.css` | Rewritten: the pottery design system. The old variable names (`--cyan`, `--amber`, `--panel`…) are kept and mapped to the new colours, so the ~80 inline styles in the views adapted without edits. **0 selectors dropped** |
| `public/index.html` | Prologue, ΚΑΣΣΑΝΔΡΑ brand, Greek numerals and subtitles in the menu, the switch, the ship and wave frieze, and the new fonts |
| `public/js/views/dashboard.js` | Hero with intro copy and tondo, Oracle panel, Greek stat captions, card subtitles |
| `public/js/ring.js` | Recoloured for the papyrus background; crenellated walls; ΙΛΙΟΝ centre |
| `public/js/core.js` | `NODE_HEX` → terracotta / ochre / Aegean; `nodeLabel()` → Α Β Γ |
| `public/js/app.js` | Prologue logic and subtitle switch (the earlier scroll-reset fix is kept) |
| `views/table.js`, `keyspace.js`, `create-table.js`, `console.js` | Emoji → typographic glyphs |
| `public/img/` | New: the drop folder for the vase picture |

The backend, the API and the data are unchanged.

---

## 7. Tests
These were run against the mock API (`redesign-glass/tools/mock-server.mjs`), with Playwright + Chromium at 1440×900 and at 420 px:

- all 12 screens plus the prologue, a full-page dashboard and mobile → `captures/`;
- **0 browser console errors**, and `node --check` passes on every JS file;
- node down: lab, ring hatching, Oracle in QUORUM (passes) and ALL (fails) — correct;
- image slot: a test image dropped into `img/` appears in the medallion and the placeholder disappears; the test image was then removed;
- subtitle switch and its persistence — correct;
- scroll reset when navigating — correct.

**Not tested:** against the live Cassandra cluster, because of the port 9042 conflict with `pres_troy`. The API contract is untouched.

---

## 8. Revert to the glass design
```bash
rm -rf ~/presentation/cassandra-admin/public
cp -r ~/presentation/redesign-odyssey/glass-version-public ~/presentation/cassandra-admin/public
```
