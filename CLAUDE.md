# The Music Genre Lineage Atlas — project guide for Claude Code

An interactive, dark-mode map of how music genres evolved and influenced one another (1865 → now, with the
Western art-music antecedents shown as an undated stem).
Static site: Vite + React 19 + TypeScript, no backend. Deployed to GitHub Pages on every push to `main`.

## Layout

| Path | What it is |
|---|---|
| `data/families.json` | The 9 super-families (id, labels, colour, row position). Order = row order on the map. |
| `data/genres/<family>.json` | One array of genre records per family. **This is where genres are added.** |
| `data/edges.json` | All influence relationships (`from` → `to`, type, strength, one-sentence note). |
| `data/journeys.json` | Curated guided paths (ordered genre steps with narration). |
| `data/artist-index.json` | Artist name → genre ids, most specific first. Drives artist search. |
| `data/gear.json` | Guitars, amps, pedals, studio gear, microphones, synthesizers, software and techniques, each with the genres it shaped. Not part of the map's layout. |
| `data/gear-survey.json` | Per genre, the artists whose gear was looked up and what they are compared with: the basis of the "often used" counts. |
| `data/gear-review.json` | Per genre, when its gear was looked for, and what was left out and why. |
| `data/ids.json` | Every genre and gear id ever published. The validator fails if one on it disappears from the data. |
| `docs/gear-research.md` | How a genre's gear is searched, counted and filed. Read before doing it. |
| `src/Atlas.tsx` | The whole interactive component (map, panels, search, journeys, gestures). |
| `src/atlas.css` | Global styles, keyframes, hover states, the title-card styles and the `max-width:720px` mobile rules. |
| `src/titleStyles.ts` | Which title-card style each genre's panel uses (family default plus per-genre exceptions). |
| `src/data/types.ts` | TypeScript types for every data record. |
| `scripts/validate-data.ts` | Data integrity check. `npm run validate`. Runs in CI and before every build. |
| `scripts/merge-additions.mjs` | Applies a batch additions JSON (genres + edges + artists + gear + edits) to `data/`. |
| `scripts/gear.mjs` | Which genres have had their gear searched (`status`), and the steps of a search. |
| `scripts/check-gear-tool.mjs` | Tests that script on invented pages. Run it after changing it. |
| `scripts/gear-pages.json` | Addresses of pages on about 1,800 artists' gear, for that script. |
| `scripts/suggest-links.mjs` | Suggests links that may be missing, with evidence; changes nothing. `node scripts/suggest-links.mjs [genre]`, usage in its header. |
| `scripts/wikidata-genre-links.json` | Wikidata's links between the atlas's genres, for that script. Rewritten by its `--refresh-wikidata`. |
| `scripts/check-sources.mjs` | Opens the pages recorded as `sources` and checks that each quoted passage is on them. |
| `scripts/check-layout.cjs` | Layout regression check in Chromium (see *Verifying a pull request*). |
| `scripts/webkit-check.cjs` | Runs the atlas in WebKit, iPhone Safari's engine family, and exercises zooming. |
| `scripts/check-gear-names.cjs` | Opens every piece of gear at phone and wide sizes and fails where the names of its genres overlap on the map. |
| `scripts/check-addresses.cjs` | Opens addresses of genres and gear at phone and wide sizes and checks what they show. |
| `scripts/check-journeys.cjs` | Walks every journey step at phone and wide sizes and fails where the step's genre is hidden. |
| `design-handoff/` | The original Claude Design export (prototype HTML, dataset, 50 chat transcripts). Reference only; never edited. |

## Commands

```bash
npm install          # once
npm run dev          # local dev server
npm run validate     # check data integrity (fails on broken references)
npm run build        # validate + typecheck + production build into dist/
```

## Adding or changing a genre (the usual task from a phone session)

1. **Research first.** Verify the emergence year, 3–5 representative artists, 1–2 gateway albums and
   exactly 3 representative tracks. Prefer the earliest canonical record for the year. Say in the reply which
   facts were verified by search and which came from memory. Record where they were found: every new genre and every
   new link carries `sources`, a list of `{"t": "Wikipedia: Grunge", "u": "https://…", "q": "the passage that backs it"}`.
   `q` is copied word for word from the page, 25 to 300 characters. Write the note from the pages themselves, not from a
   search summary: quote what carries its main claim, and claim nothing the cited pages do not say. For a genre, quote
   what dates it. `node scripts/check-sources.mjs --since origin/main` confirms the passages and fails on a new record
   without any (behind a proxy, as in a cloud session, put `NODE_USE_ENV_PROXY=1` in front). The panels list the
   pages, not the passages. Genres and links from before December 2026 have none; the validator holds their number and
   it only goes down, so add sources when you rework one.
2. **Pick the family file** (`data/genres/<fam>.json`) and append a record:
   ```json
   { "id": "lowercaseid", "name": "Display Name", "fam": "rock", "fam2": "soul", "year": 1971,
     "role": "branch", "yOff": 120, "aka": "Alt Name · Other Name",
     "def": "One or two sentences.", "traits": [{"k":"Rhythm / groove","v":"…"}, …4 items…],
     "why": "One sentence on why it sounds the way it does.",
     "artists": ["…"], "albums": [{"t":"Album","a":"Artist"}],
     "tracks": [{"t":"Track","a":"Artist","why":"optional one-liner"}, {…}, {…}],
     "tempo": "90–130 BPM", "tempoNote": "optional caveat when the range is wide" }
   ```
   - `role`: `foundational` | `branch` | `hybrid` (needs `fam2`) | `revival` | `rising` (pulsing, for current frontiers).
   - `yOff` is the vertical offset in px from the family row centre. The layout has an automatic de-overlap pass,
     so a plausible value (0, ±60 … ±300) is enough; avoid the exact `yOff` of a same-year neighbour.
   - `"wellKnown": true` (optional) is for a genre more famous than its link count here: it puts its name ahead of
     similarly connected genres far out. After adding links or a foundational genre, check that no better-known name
     left the farthest zoom (`data-lt` on `.gx-nl`, against `main`). Use this flag for that, never an invented link.
   - Trait keys in use: `Rhythm / groove`, `Harmony`, `Melody`, `Texture / timbre`, `Vocal approach`,
     `Song structure`, `Production`, `Scene / context`.
   - Omit `tempo` where BPM is meaningless (ambient, drone, free jazz, classical traditions).
   - The panel's title card takes the family's default style. If another fits the genre better (a punk offshoot in
     the rock family, an ambient genre in the jazz family), add its id under that style in `src/titleStyles.ts`.
3. **Wire it in** with edges in `data/edges.json`. `node scripts/suggest-links.mjs <id>` lists
   likely ones once the record is in; each is a lead to research, and many are rightly absent because a genre between
   carries the descent. Every genre needs at least one edge, and anything after 1900
   should have a predecessor. `rel` is one of `origin` (direct historical descent), `stylistic`, `production`,
   `scene` (adjacency, not descent), `revival` (descent too: it runs from the revived genre to the one reviving it
   and can be a genre's trunk), `bridge` (cross-family link). `strength` is normally 0.3–0.9
   (a handful in the data sit at 0.25 or 0.95; the validator accepts anything above 0 up to 1).
   Never add a second edge with the same `from`/`to`; edit the existing one instead.
4. **Index the artists** in `data/artist-index.json` (specific genre first, then parents/roll-ups), including
   well-known acts whose micro-genre is not a node.
5. **Look for its gear** (`docs/gear-research.md`), and record the search in `data/gear-review.json` even when it found nothing:
   the validator fails on a new genre without it. The same goes for a genre whose definition, date or artists you rework:
   `node scripts/gear.mjs status <id>` says whether it was searched, what is filed and what was left out.
6. **Run `npm run validate`.** Fix every error; read the warnings (journeys whose consecutive steps have no
   edge will not light up, backwards-in-time influences, orphans).
7. Optional: add a journey in `data/journeys.json` when a lineage tells a story (6–10 steps, each step a genre id
   plus 1–2 sentences). Consecutive steps must be connected by an edge.
8. Commit on a branch (not `main`) with a message like
   `data: add Country Rock, Soft Rock; re-date New Post-Punk to 2017`, push it, and **open a pull request into
   `main`**. The PR body lists what changed, which facts were verified by search vs. from memory, and the results
   of the checks below.
9. **Have a second agent verify the PR** before it is merged (see *Verifying a pull request*). The author's own
   checks don't count as the verification. Merging to `main` is the owner's call; GitHub Pages redeploys about a
   minute after the merge.

**Gear** (`data/gear.json`): a record is `id`, `name`, `aka` (searchable), `kind` (the list is `GEAR_KINDS` in
`src/data/types.ts`), `maker`, `when` (free text), `def`, `sources`, and `genres`, a list of `{id, note, sources}`. List a genre only
where a page says the gear shaped its sound, not that someone once used it. Never put gear in `data/edges.json`: link count
sets a genre's disc size, name rank and seat, so it would move the map. `node scripts/check-sources.mjs tr808` checks one.
Famous gear is missing where its pages only list users, or call it good for everything. Searched on 2026-12-30 without a genre to show for it: the SM57 and SM58,
Neve and API preamps, the Distressor, Kaoss Pad, Omnichord, Moogerfoogers, volcas, sampling pads (SPD, Octapad, V-Drums), the glockenspiel, the Höfner bass (the Beatles only). Add one when a page ties it to a genre's sound.
Each hand percussion instrument has `percussion` among its other names, so that a search for the word lists them all (a name shared by more than ten pieces is not cut at ten).

`maker` is a list, since one record can cover two makers (HH and Carlsbro), and is `[]` for a general type (fuzz, banjo). `line` names the
maker's own family of models where the atlas has two or more of them ("Offset guitars": Jazzmaster, Jaguar, Mustang). The maker is who makes or made it,
not who owns the brand now, and spelled one way throughout. The validator checks all of this. Makers have no page or address of their own.

**Ids are for good.** Every genre and piece of gear has a web address made of its id (`#/genre/shoegaze`, `#/gear/jazzmaster`), and the
owner means to link to them from elsewhere (a gear map, their own gear and songs). So an id is never renamed, reused or dropped:
`data/ids.json` lists every one published (nothing is ever taken off it), `merge-additions.mjs` adds new ones (by hand, add it there), and one that has to go moves to `retired`, with the id
that takes its place, which its old address then opens (`rectifier` leads to `mesaboogie`). Changing a `name` is free. The address
follows what is open by replacing the history entry, so Back still leaves the atlas (`writeAddress`, `readAddress` in `src/Atlas.tsx`).

**Often used gear** (`used` on a gear record) is the second list, for gear that many of a genre's artists play but no page says
shaped its sound. It is a count: `{id, elsewhere, by}`, where `by` names each artist with a source and either the passage (`q`)
or, for a rig diagram that is only a picture, what it shows (`pic`), and `elsewhere` is how many of the comparison artists use
it. Everyone surveyed for a genre is in `data/artist-index.json` (the
validator checks), so gear, artist and genre hold together. The artists looked up, users or not, and the comparison group (who, how counted, who was left out)
stand once per genre in `data/gear-survey.json`. The
validator holds the rule: at least 3 artists, and at least twice the rate elsewhere. A genre is under `genres` or `used`, never both.
New Post-Punk's comparison side was counted by script and not read; shoegaze's was.

**Searched or not** (`data/gear-review.json`): per genre, the day its gear was looked for (`on`), what was left out and why
(`leftOut`), and what else the next search should know (`note`, needed when nothing was filed). It is not shown on the site. The
genres from before December 2026 whose gear nobody has looked for are listed there too (`notSearched`): the list only gets shorter, and the
validator fails on any genre that is in neither. The method, the tools and what has
gone wrong before are in `docs/gear-research.md`: read it before searching. Some sites, Equipboard among them, refuse automated visits;
do not work around that.

For a batch, or a genre with its gear, write one additions JSON (see the header comment in
`scripts/merge-additions.mjs` for the shape) and run `node scripts/merge-additions.mjs file.json`.

## Editorial tone

Concise and musicologically specific. Definitions name the sonic grammar (rhythm, harmony, texture, production,
scene), not hype. Nodes are genres with a shared sound, not scenes or cities: Madchester earns a node because it
had one sound; Laurel Canyon or Oxford do not, and live in a genre's `Scene / context` trait instead. Date a
genre to its first canonical records, not its naming or commercial peak. Keep "rising" for genres still forming.

## Design rules

- Dark, in the manner of printed music: record sleeves, gig posters, family-tree charts. Warm near-black
  ground, no vignettes or translucent cards on the map; the only glow is the nodes' own. One typeface does the UI: Archivo (variable width),
  condensed and heavy for names and headings, regular for prose, tabular figures for years. No monospace and no
  widely tracked capitals outside the title cards.
- Family colours live in `data/families.json`; do not add new colours ad hoc. The nine were chosen so that rows
  that touch are far apart for normal and colour-blind vision. Before changing one, check the set in row order
  against the lightness band, chroma floor, neighbour separation (OKLab ΔE ≥ 15) and protan/deutan separation (≥ 8).
- Nodes are tinted glass, not solid balls: a disc lit from above in the family colour, thin rim, soft glow, over the
  ground colour so the lines stop at its rim (`.gx-disc` in `src/atlas.css`). Only the glow eases: the rim's alpha
  changes with the zoom tier, so a transition on it would start about a thousand on every tier change. The glass is denser far out, where a disc is a
  few pixels and must read as a dot of colour, and thins close in (`DISC_GLASS`). A selected or current-step disc
  brightens and its glow swells. The role shows in the make: foundational adds a halo ring, a hybrid blends its two
  families, a revival is a dashed shell, a rising genre carries a pulsing ring. The legend key must match. The
  owner rejected both flat discs ("very basic") and opaque glossy balls ("janky"); keep the restraint.
- Each genre's main parent link (the trunk) is drawn at rest so the lineage reads without selecting anything;
  every other edge stays a faint trace until a selection, hover, journey or focus lights it. A resting trunk is a
  guide: it thins and fades as you zoom in (`restFade` in `drawEdges`), so close up the discs and names are not
  sitting on a mat of cables. Loudness is the thing to watch in this design: when everything is bright and heavy at
  once (solid discs, thick lines, bold names) it reads as crowded and cheap.
- Genre names are drawn by zoom tier (`LOD_K` in `src/Atlas.tsx`): they keep a readable screen size at every zoom,
  landmarks are named first (by link count, plus 8 for a foundational genre and `WELL_KNOWN` for one flagged
  `wellKnown`), and `computeLod` guarantees no two shown names overlap. The five antecedents are
  the exception to landmarks-first: they are a set, so all five are named at every zoom (two anonymous dots beside
  three named ones read as a bug to the owner); long ones wrap to two lines (`ROOT_NAME_W`) and the stem's spacing
  (`ROOT_GAP`) is what that needs at the farthest tier. The time ruler is pinned to
  the viewport and follows the map (`syncRuler`); the header band behind the title, toolbar and ruler is solid, so
  the map never shows through it.
- Where a genre is drawn puts its date first. The time scale (`CP` in `src/Atlas.tsx`) is not linear: a stretch of
  years gets width for the genres in it, so 1897–1945 is narrow and 2000–2027 wide. The map cannot get wider to make
  room (a phone without a notch fits the whole map edge to edge at a scale where names are about 10px, `fitCalc`), so width
  for one stretch comes from another, and 1865–1897 keeps nearly all it had (0.08 of the width): with less, Ragtime
  stands beside the antecedents' names and the Jazz lane label has nowhere to go far out (Modern Classical, 1894, is the first genre of that row: at 1894 the label fits only with Ragtime seated at the top of it, `yOff` -150). The de-overlap pass (`declutter`) costs a
  sideways step by the years it stands for, so a genre is moved up or down before it is moved off its year, and lets
  it leave its family's row when the row is full around its date, by a capped distance past the row or past where it
  was authored (`SPILL`), but not upward from the first row: the desktop landing starts just above that row, and a
  genre seated higher stood under the header and pushed the Rock lane label behind the legend. The owner chose this ("true
  year first, with a cap"): a disc a little outside its lane reads better than one drawn years late. Any change to
  the scale, the pass or a crowded row re-deals the neighbours: before calling it an improvement, measure every genre
  in years off its date against `main`, list the ones that got worse, and count the lane labels at each phone zoom
  tier. Moving the last year on (2027 since December 2026) is not such a change: it is one more `CP`
  point past 1 at the pace of 2010–2026, drawn into the blank margin right of the newest genres (170px at 2026, about
  19.5px a year), with `maxYear` and `MAX_YEAR` in `scripts/validate-data.ts`; no genre moves, the phone fit is the
  same and the desktop landing keeps the frame it had at 2026.
- Rows are not equally full, so they are not equally tall. The rock row (72 genres) and the electronic row (53) run
  further down than the others (`GROW` in `src/Atlas.tsx`; each row's lane is in `LANE`): a full row is what pushed
  genres off their years and into the rows next door, and no choice of seats fixes that. A row grows downward only,
  so its top, the line its `yOff` values are measured from, the rows above and the desktop landing stay where they
  were; in those two rows `yOff` runs to about +700 (rock) and +710 (electronic) below that line. When a row fills
  up again, compare its lane height per genre with the other rows before trying seats, links or the time scale. On a
  phone emulator without a notch the whole-map fit is set by the map's width and there is height to spare. That is
  not the owner's phone: with its notch, and the home-screen app laying the page out 812pt tall, there are about
  460pt between the ruler and the bottom controls, and the map became too tall for that at the old smallest scale
  (0.105): the owner's screenshot of 2026-12-03 shows the whole Global row behind the controls. A phone's fit may now
  go down to 0.085 (`fitCalc`), so there the fit is set by the map's height, about 0.09, with a margin left and
  right; every 200px of row height takes about 4% off it and off the size of the names, and about 290px more
  map height brings that phone to the 0.085 floor, past which the last row goes behind the controls again. To see
  it off the phone,
  simulate it in Chromium: a 402x812 viewport with `Emulation.setSafeAreaInsetsOverride` at 62pt top and 0 bottom
  (the short page), and 402x874 with 62 and 34 (the page when `syncAppHeight` takes hold). Run that on `main` and
  the branch for any change to a row's height, the fit or the phone's header and bottom controls.
- Lane labels (a family's name at the head of its row, the heading over the antecedents stem) follow the same
  tiers: one word far out ("Soul"), spelled out close in ("Soul Lineage"), placed by `computeLod` clear of discs
  and names, and positioned per tier by generated CSS (`bandCss`). Nothing written on the map may be left at a size
  nobody can read: scale it by tier or hide it (`.gx-near` hides the natural-size captions until they are legible).
- Zooming must stay cheap on an iPhone, and Chromium cannot tell you whether it is: iPhone Safari re-rasterises
  the map layer on every zoom step. The first redesign crashed the page on the owner's phone when zooming; in
  WebKit that build peaked at about 2.1GB against 1.5GB before it (`scripts/webkit-check.cjs`). The rules that
  came out of that: names and lane labels switch tier in one step with no CSS transition; a name the tier hides is
  `visibility:hidden` (not `opacity:0`, which is still painted); text on the map never carries a blurred shadow
  (`LABEL_HALO` is a hard outline); rising genres stack above every other disc, so nothing is drawn over their
  animated ring and forced into a layer of its own.
- Nothing may visibly change state because a gesture started. While a pinch is live (`.gx-perf`) the disc glows
  are dropped and the pulse is paused, as they always were, and that is all: names stay at their tier's size
  (tiers switch live during the pinch) and discs keep their glass. Flattening the discs or letting names ride the
  zoom and snap back on release was tried and read as jank.
- A phone lands on the whole map, between the ruler and the bottom controls (`fitView`, which also
  sets the smallest zoom, `kMin`). The legend button and the zoom buttons stand in one row at the bottom (on the year
  slider while that is open) and ride above a sheet or journey card (`syncPeek` publishes its height as `--peek-h`). Overlays are opaque. Phone
  offsets must include `env(safe-area-inset-*)`: the emulator has no notch, the phone does. At the top the inset is not
  enough: in the home-screen app iOS blurs and dims whatever the page draws in a band reaching about 32pt below it
  (the title's first line and the toolbar's top edge were smeared on the owner's phone), so everything placed from
  the top of the screen is placed from `--st` (`src/atlas.css`), and a new element up there must be too. The iPad has
  the same band (inset 32pt), so on a wide screen the header, the ruler, the paths list and the top of the side panel
  are pushed down by `--hd`, which comes from `--st` and is 0 without a status bar. Zoomed all the way
  out on a phone is that same framed view: after a pinch, a drag, the minus button or closing a sheet the map
  settles back to the fit (`settleOut`). Not on desktop, not while a sheet, a journey card or the open legend is up, not while a family is focused, and not on a
  screen too short to hold the whole map, where the rest stays a pan away. `settleOut` works the fit out afresh
  (`fitCalc`): what `fitView` last left in `kMin` was computed under whatever stood on screen then, so anything
  keyed on it must be tried after a sheet or journey card has been shown, with the legend open (`clearances`
  skips an overlay that reaches into the top 35% of the screen, so that fit is a different one), and on desktop
  after the fit button.
- The year slider starts shut, and shut it is not on screen: all there is of it is the last of the zoom buttons (a
  clock), which opens and shuts it; the ✕ in the open slider shuts it too (`timeline` in the state,
  `toggleTimeline`). The owner asked for this on 2026-12-10: open, it covered the map on a phone held sideways, there
  was no way to put it away, and it "is only really useful once"; a one-line bar in its place (PR #57) was "still in
  the way for exploring especially on phone screens". A year that has been set stays set when the slider is shut, and
  history goes on playing: the button then shows the year in place of the clock, so a map with genres missing says
  why. The button is not there in a journey or under a phone's sheet, where the slider is not either. On a phone the
  legend and the five buttons are one row at the bottom of the screen (`--tlb` in `src/atlas.css`), on the slider
  while it is open: the shut legend is as wide as the buttons leave, and the open legend, which needs 182px for the
  family names, stands above the row. Opening or shutting the slider changes the room for the map, so a map resting
  at the whole-map fit is fitted again and one the user has moved is left alone. On a phone held sideways (a wide
  layout under 520px tall) the buttons stand at the bottom right: from 120px up, five of them reach the header.
  The phone figures in this guide from before that date (460pt between the ruler and the controls, a fit of about
  0.09) were measured with the slider open; shut, the owner's phone has 119pt more and the fit is set by the map's
  width again (about 0.112), with about 45pt to spare under the last row on the 874pt page and 30pt on the 812pt one.
- A journey step frames the steps so far, and the genre it has reached is always in view (`fitJourney`). Names keep
  their size on screen, so the frame is fitted around them at the size they are drawn at (`nodeExt`), not around a
  margin in map units, and the current genre is kept clear of the header, the card and the zoom buttons whatever
  else has to give. On a phone the card grows with the step's text and the zoom buttons ride on it (`writePeek`
  puts them there before the room is measured): a longer text leaves the map less room, but it no longer hides the
  genre. `node scripts/check-journeys.cjs` walks every step on three phone layouts (`wide` for desktop and an iPad
  both ways up, `all` for both); run it after a change to a journey, the card or the framing.
- The legend on a phone is a popover: a tap outside it puts it away and does nothing else, so a family picked in
  it stays focused, and it takes the next tap away to let the focus go (the owner's expectation; it used to drop
  the focus and leave the legend open). While the view is still the one the focus made, putting the legend away
  frames the family again for the room that frees, and letting the focus go returns the map to where it was before
  the focus; once the user has moved the map, neither happens (`followFocus`). On a wider screen (desktop, a tablet)
  the legend is a standing panel, open from the start: a click on the map leaves it alone until a family is focused,
  and then puts it away in the same two steps (the owner expected that on an iPad). The focus chip and the
  breadcrumb stand under the ruler at every width: in the header row the toolbar lay over them on an iPad.
- The header on a wide screen is the title on the left and the toolbar on the right, and the side panel (408px,
  with a genre or a link open) takes its width off the right: the toolbar stands left of the panel, never under
  it. What the header gives up depends on the width that leaves (`headTight` in `src/Atlas.tsx`, classes `gx-hc1`
  to `gx-hc3`): first the toolbar's buttons lose their words and the search box narrows, then the title goes onto
  two lines, then (a tablet held upright with the panel open) the title goes. A lineage trail longer than its room
  scrolls sideways and opens at its newest step. Check a header change from 721px to 1440px wide with and without
  the panel: the owner uses an iPad (1180x820) as well as the phone.
- The owner runs the atlas from the iPhone home screen. There iOS lays the page out short of the screen by the
  height of the top inset (812pt of 874pt on their phone) and leaves the strip at the bottom empty. `syncAppHeight`
  makes the page as tall as the screen only where it measures exactly that, and undoes it if the engine does not
  then count the bottom of the screen as part of the page. On the owner's phone this now takes hold: their
  screenshot of 2026-12-02 shows the page 874pt tall, the year slider ending 48pt above the bottom of the screen
  (the bottom inset and the slider's margin). Through 2026-12-01 it did not, and the page stayed 812pt; the one
  change in between that touches it is that `syncAppHeight` also runs at mount, before the first paint, but the
  cause is not established. Where the page does stay short, its bottom edge is well above the home indicator, so
  the room the phone rules keep for the indicator is given back (`--sb`, which every bottom offset uses in place of
  `env(safe-area-inset-bottom)`). No emulator or desktop WebKit has this mode: a change to it, or to how the root
  is sized, can only be confirmed on the phone.
- A genre's panel lists its `origin`, `stylistic`, `production` and `revival` links under Predecessors and Descendants,
  strongest first (equal strengths in the order of `data/edges.json`), each as a row whose label opens the link and its
  note; `scene` and `bridge` links stand apart under Cross-scene connections as cards that print the note. The first
  Predecessors row is the strongest link, which is not always the trunk: the trunk prefers an `origin` link, then one
  from the genre's own family (Synthwave lists Synth Pop, 85%, first; its trunk comes from Italo Disco).
- Gear is a third kind of selection beside a genre and a link (`gearId`; `panelOpen` is true for any of the three). It
  is found by search or from the chips in a genre's panel: Key Gear, grouped by kind (`GEAR_KINDS`) once there are more
  than six, and Often Used by Its Artists, each with its count. A piece's page keeps the two apart as well, and lights both on the map. A search for a kind ("amps", "fx", "rack": `KIND_WORDS` holds the everyday words) lists all of it, and so does one for a maker ("fender", "roland synths", "fender bass"; `gearFamily`) or a family of models ("offset guitars"). The foot of a piece's page lists the rest of its maker's gear, its own family of models first (`relatives`). Its genres are lit and framed, and no line is lit:
  the genres share a tool, not a lineage. Some gear reaches from the first row to the last, so its frame may go as far
  out as the whole-map fit (0.085 on a phone, 0.105 wider), and lit names are drawn at the landmarks' size (`.gx-gear`).
  All of them are lit whatever the tier, so `computeLod` does not keep them apart: `gearNames` moves one that would run into another
  sideways, beside, below or above its disc. `node scripts/check-gear-names.cjs all` opens every piece and fails on an overlap.
  On a tablet held upright the open legend is folded, for there is no room between it and the panel. A phone held
  sideways is too short for the widest-reaching gear: some of its genres are a pan away.
- Title cards (the head of a genre's panel) are the one place display faces other than Archivo appear, set in the
  genre's own print idiom. Styles are CSS classes in `src/atlas.css`; keep a new one to type, flat colour and
  simple pattern, and render it with a short and a long genre name before adding it.
- Edge style encodes the relation type (solid origin, dashed stylistic, dotted production, sparse dots scene,
  dash-dot revival, heavy dash bridge). Line weight encodes strength. Keep that mapping intact.
- The map transform, pinch/pan and hover highlighting are imperative DOM writes on purpose (see the comment at the
  top of `src/Atlas.tsx`); routing them through React state re-introduces visible flicker and iOS drag lag.
- Edges are drawn on a viewport-sized `<canvas>` (see `drawEdges` in `src/Atlas.tsx`), cached in an offscreen bitmap
  and blitted while panning. Do not move them back into the pannable DOM layer as SVG: WebKit re-rasterises that
  layer tile by tile on the main thread and the map lags behind the finger on iPhone. Edge taps use `hitEdge`.
- Any visual or interaction change must be checked in a real browser at a desktop width (≥1200px) and a phone
  width (≤430px). Use Playwright screenshots; `npm run dev` then script against `http://localhost:5173`.
- Mobile rules live in the `@media (max-width:720px)` block of `src/atlas.css`; `isMobile` in the component is the
  same breakpoint.

## Verifying a pull request

There is no unit-test suite. These checks are the tests, and a separate agent that did not write the change runs
them on the PR branch and reports back (as a PR comment) before merge:

1. `npm install`, then `npm run build` (validate + typecheck + production build). Must pass. Compare the
   validate warning count with `main`: any new warning needs a reason.
2. **Layout regression.** Serve `origin/main` from a separate worktree and the PR branch from the checkout, and
   run the PR branch's copy of the script against both:
   ```bash
   git fetch origin main && git worktree add /tmp/verify-main origin/main
   (cd /tmp/verify-main && npm ci && npx vite --port 5174 --strictPort) &
   npx vite --port 5173 --strictPort &
   until curl -sf localhost:5173 >/dev/null && curl -sf localhost:5174 >/dev/null; do sleep 1; done
   ATLAS_URL=http://localhost:5174/ node scripts/check-layout.cjs snapshot /tmp/before.json
   node scripts/check-layout.cjs snapshot /tmp/after.json /tmp
   node scripts/check-layout.cjs compare /tmp/before.json /tmp/after.json
   ```
   It fails on any new overlapping node pair at desktop (1440px) or phone (390px) width and lists displaced nodes
   for review. Its screenshots show only the initial fitted view, so new nodes are checked in step 4. Stop the
   servers and `git worktree remove --force /tmp/verify-main` afterwards.
3. **In WebKit.** The owner uses the atlas on an iPhone, and Chromium has passed changes that broke there. Build
   the branch and `main` (`npx vite build --base=./`), serve each with `npx vite preview`, and run
   `node scripts/webkit-check.cjs <url> <outDir>` against both (`apt-get install -y webkit2gtk-driver xvfb` if
   `WebKitWebDriver` is missing). It must report `ok: true`; compare `peakMemoryMB` with `main` and look at its
   three screenshots. It is software-rendered desktop WebKit: it has no notch and no iOS memory limit, so say in
   the report that it is not a phone, and for anything touching zoom, pan or layout ask the owner to try it on the phone before it
   is merged and say in the PR that this is still to do. Run one WebKit session at a time (two compete and the
   memory figures stop being comparable; identical runs already differ by about 0.2GB), keep other servers off ports
   4460–4489, which the script draws its driver port from, and stop only the processes you started: a `pkill` by
   name also ends another agent's run.
4. **In the browser** at both widths (the dev server is fine; use `npm run build && npx vite preview` for anything
   that might differ in production): search for each new or changed genre, select it, and check that
   its panel, predecessors and lit edges render. For UI changes, also exercise the touched interaction (pan,
   pinch, journeys). For a new or edited journey, or a change to the journey card or its framing,
   `node scripts/check-journeys.cjs all` must exit 0.
5. **Data review**: each new genre follows *Adding or changing a genre* and *Editorial tone*. Check the
   date is the first canonical record, there are exactly 3 tracks, the edges are plausible with no duplicate
   `from`/`to`, and the artist-index entries are correct. Run `node scripts/check-sources.mjs --since origin/main`
   (exit 0, and open by hand any page it could not read), `node scripts/gear.mjs status --since origin/main` (a changed genre without a gear search needs
   a reason), then read each new note against its passages and pages: a claim that is on none of the cited pages is a finding. Spot-check the rest by search, and flag anything
   doubtful rather than silently fixing it.

The verifier reports each check as passed or failed with evidence (command output, screenshots). It does not
approve or merge.

## Deployment

`.github/workflows/deploy.yml` validates, builds and publishes `dist/` to GitHub Pages on push to `main`.
The base path is derived from the repository name (`/<repo>/`). To serve from a custom domain, add the domain to
`public/CNAME` (the workflow then builds with base `/`) and point DNS at GitHub Pages.
