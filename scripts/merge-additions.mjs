// Merge an "additions" JSON file into data/. Used for batch research drops (e.g. from a Claude session
// that prepared several genres at once). Shape:
// { genres:[Genre], edges:[Edge], artistIndex:{name:[ids]}, modify:[{id, field, value}],
//   gear:[Gear], gearKey:[{gear, id, note, sources}], gearUsed:[{gear, id, by, elsewhere}],
//   gearSurvey:{genre:{artists, elsewhere}}, gearReview:{genre:{on, leftOut, note}} }
//   Every new genre needs its entry in gearReview, with or without gear (see "Gear" in CLAUDE.md); `gear.mjs file` writes
//   gearUsed, gearSurvey and gearReview. In gearKey and gearUsed, `gear` is a gear id and `id` a genre id. A new piece goes under
//   `gear` with its `maker` (`[]` for a general type) and `genres: []`, and its genres under gearKey and gearUsed. A second gearReview entry for a genre adds to the first.
//   modify.id = genre id → set `field` (or "traits[Key]" to replace one trait by key) to `value`
//   modify.id = "artistIndex" → field is the artist name; value ids are PREPENDED when the reason says
//   "prepend", otherwise appended.
// Usage: node scripts/merge-additions.mjs path/to/additions.json
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'data');
const file = process.argv[2];
if (!file) { console.error('usage: node scripts/merge-additions.mjs additions.json'); process.exit(2); }
const add = JSON.parse(readFileSync(file, 'utf8'));
const rd = (p) => JSON.parse(readFileSync(path.join(dataDir, p), 'utf8'));
const wr = (p, v) => writeFileSync(path.join(dataDir, p), JSON.stringify(v, null, 2) + '\n');

const families = rd('families.json');
const genresByFam = Object.fromEntries(families.map((f) => [f.id, rd(`genres/${f.id}.json`)]));
const edges = rd('edges.json');
const artistIndex = rd('artist-index.json');
const allIds = new Set(Object.values(genresByFam).flat().map((g) => g.id));
const gear = rd('gear.json'), gearSurvey = rd('gear-survey.json'), gearReview = rd('gear-review.json');
const touched = new Set();

for (const g of add.genres || []) {
  if (allIds.has(g.id)) { console.warn(`skip genre ${g.id}: already exists`); continue; }
  if (!genresByFam[g.fam]) throw new Error(`genre ${g.id}: unknown fam ${g.fam}`);
  genresByFam[g.fam].push(g); allIds.add(g.id); touched.add(g.fam);
  console.log(`+ genre ${g.id} (${g.fam})`);
}
const edgeKey = (e) => `${e.from}>${e.to}`;
const existing = new Set(edges.map(edgeKey));
for (const e of add.edges || []) {
  if (existing.has(edgeKey(e))) { console.warn(`skip edge ${edgeKey(e)}: exists`); continue; }
  edges.push(e); existing.add(edgeKey(e));
}
console.log(`+ ${(add.edges || []).length} edges`);
for (const [name, ids] of Object.entries(add.artistIndex || {})) {
  if (artistIndex[name]) { for (const id of ids) if (!artistIndex[name].includes(id)) artistIndex[name].push(id); }
  else artistIndex[name] = ids;
}
const findGenre = (id) => { for (const f of Object.keys(genresByFam)) { const g = genresByFam[f].find((x) => x.id === id); if (g) { touched.add(f); return g; } } return null; };
for (const m of add.modify || []) {
  if (m.id === 'artistIndex') {
    const cur = artistIndex[m.field] || [];
    const fresh = m.value.filter((id) => !cur.includes(id));
    artistIndex[m.field] = /prepend/i.test(m.reason || '') ? [...fresh, ...cur] : [...cur, ...fresh];
    continue;
  }
  const g = findGenre(m.id); if (!g) throw new Error(`modify: unknown genre ${m.id}`);
  const tm = /^traits\[(.+)\]$/.exec(m.field);
  if (tm) { const i = g.traits.findIndex((t) => t.k === tm[1]); if (i >= 0) g.traits[i] = m.value; else g.traits.push(m.value); }
  else g[m.field] = m.value;
  console.log(`~ ${m.id}.${m.field}`);
}
// ── gear ──
for (const x of add.gear || []) {
  if (gear.some((g) => g.id === x.id)) { console.warn(`skip gear ${x.id}: already exists`); continue; }
  gear.push({ ...x, genres: x.genres || [] }); console.log(`+ gear ${x.id}`);
}
const piece = (l) => { const x = gear.find((g) => g.id === l.gear); if (!x) throw new Error(`gear ${l.gear}: no such piece; add its record under "gear"`); if (!allIds.has(l.id)) throw new Error(`gear ${l.gear}: unknown genre ${l.id}`); return x; };
for (const l of add.gearKey || []) {
  const x = piece(l), was = x.used?.findIndex((u) => u.id === l.id) ?? -1;
  if (x.genres.some((g) => g.id === l.id)) { console.warn(`skip ${l.gear} → ${l.id}: already Key Gear`); continue; }
  if (was >= 0) { x.used.splice(was, 1); if (!x.used.length) delete x.used; console.log(`~ ${l.gear} → ${l.id}: from often used to Key Gear`); }
  x.genres.push({ id: l.id, note: l.note, sources: l.sources }); console.log(`+ ${l.gear} → ${l.id} (Key Gear)`);
}
for (const l of add.gearUsed || []) {
  const x = piece(l);
  if (x.genres.some((g) => g.id === l.id)) { console.warn(`skip ${l.gear} → ${l.id}: already Key Gear, which says more`); continue; }
  const entry = { id: l.id, by: l.by, elsewhere: l.elsewhere }, was = x.used?.findIndex((u) => u.id === l.id) ?? -1;
  if (was >= 0) x.used[was] = entry; else (x.used ??= []).push(entry);
  console.log(`${was >= 0 ? '~' : '+'} ${l.gear} → ${l.id} (often used)`);
}
for (const [id, s] of Object.entries(add.gearSurvey || {})) {
  // counts filed earlier belong to the survey they were made in: a new one has to bring them all again
  if (gearSurvey[id]) {
    const old = gear.filter((x) => x.used?.some((u) => u.id === id) && !(add.gearUsed || []).some((l) => l.gear === x.id && l.id === id)).map((x) => x.id);
    if (old.length) throw new Error(`gearSurvey ${id}: a survey is on file, and ${old.join(', ')} was counted in it. Count it again in the new one, or take it out first`);
  }
  gearSurvey[id] = s; console.log(`+ gear survey ${id}`);
}
for (const [id, r] of Object.entries(add.gearReview || {})) {
  if (!allIds.has(id)) throw new Error(`gearReview: unknown genre ${id}`);
  const was = gearReview.genres[id] || {}, left = [...(was.leftOut || []).filter((l) => !(r.leftOut || []).some((n) => n.gear === l.gear)), ...(r.leftOut || [])], note = [was.note, r.note].filter((n, i, a) => n && a.indexOf(n) === i).join(' ');
  gearReview.genres[id] = { ...(r.on || was.on ? { on: r.on || was.on } : {}), ...(left.length ? { leftOut: left } : {}), ...(note ? { note } : {}) };
  if (gearReview.genres[id].on) gearReview.notSearched = gearReview.notSearched.filter((g) => g !== id);
  console.log(`${was.on || was.leftOut ? '~' : '+'} gear review ${id}`);
}
// what is filed is no longer left out
for (const l of [...(add.gearKey || []), ...(add.gearUsed || [])]) {
  const r = gearReview.genres[l.id], name = piece(l).name; if (!r?.leftOut?.some((o) => o.gear === name)) continue;
  r.leftOut = r.leftOut.filter((o) => o.gear !== name); if (!r.leftOut.length) delete r.leftOut; if (!r.on && !r.leftOut) delete gearReview.genres[l.id];
  console.log(`~ ${l.gear} is no longer left out of ${l.id}`);
}

for (const f of touched) wr(`genres/${f}.json`, genresByFam[f]);
wr('edges.json', edges);
wr('artist-index.json', Object.fromEntries(Object.entries(artistIndex)));
// published ids are kept in one list, so that none is lost or used twice (see IdLedger in src/data/types.ts)
const ids = rd('ids.json');
[['genres', [...allIds]], ['gear', gear.map((x) => x.id)]].forEach(([k, now]) => { ids[k] = [...new Set([...ids[k], ...now])].sort(); });
wr('ids.json', ids); wr('gear.json', gear); wr('gear-survey.json', gearSurvey); wr('gear-review.json', gearReview);
console.log('merged. Now run: npm run validate');
