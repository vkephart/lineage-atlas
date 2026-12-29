/**
 * Data integrity check for data/*.json. Run with `npm run validate`.
 * Exits non-zero on errors; warnings are printed but do not fail the build.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Edge, Family, Genre, Journey, ArtistIndex, Gear, GearReview, GearSurvey, IdLedger, Rel, Role, Source } from '../src/data/types';
import { GEAR_KINDS } from '../src/data/types';
import { BY_STYLE } from '../src/titleStyles';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'data');
const read = <T,>(p: string): T => JSON.parse(readFileSync(path.join(dataDir, p), 'utf8')) as T;

const families = read<Family[]>('families.json');
const edges = read<Edge[]>('edges.json');
const gear = read<Gear[]>('gear.json');
const survey = read<GearSurvey>('gear-survey.json');
const review = read<GearReview>('gear-review.json');
const journeys = read<Journey[]>('journeys.json');
const artistIndex = read<ArtistIndex>('artist-index.json');
const ledger = read<IdLedger>('ids.json');

const errors: string[] = [];
const warnings: string[] = [];
const err = (m: string) => errors.push(m);
const warn = (m: string) => warnings.push(m);

const ROLES: Role[] = ['foundational', 'branch', 'classic', 'hybrid', 'revival', 'rising'];
const RELS: Rel[] = ['origin', 'stylistic', 'production', 'scene', 'revival', 'bridge'];
const MIN_YEAR = -380;
const MAX_YEAR = 2027;
/** Records from before sources were kept (December 2026). A new genre or link needs `sources`, so these only go down. */
const UNSOURCED = { genres: 1, links: 1055 };

const checkSources = (where: string, list: Source[] | undefined) => {
  if (list === undefined) return;
  if (!Array.isArray(list) || !list.length) { err(`${where}: sources must be a non-empty array (leave it out if there are none)`); return; }
  list.forEach((s, i) => {
    if (!s.t) err(`${where}: source ${i} needs a title (t)`);
    if (!/^https:\/\/[^\s"<>]+$/.test(s.u ?? '')) err(`${where}: source ${i} needs an https address (u)`);
    if (!s.q || s.q.length < 25) err(`${where}: source ${i} needs the passage that backs the fact (q), not just a name`);
    else if (s.q.length > 300) err(`${where}: source ${i} quotes more than 300 characters`);
  });
};

// ── families ──────────────────────────────────────────────────────────────
const famIds = new Set<string>();
families.forEach((f) => {
  if (famIds.has(f.id)) err(`duplicate family id "${f.id}"`);
  famIds.add(f.id);
  if (!/^#[0-9a-f]{6}$/i.test(f.color)) err(`family ${f.id}: color must be #rrggbb`);
  if (!/^\d{1,3},\d{1,3},\d{1,3}$/.test(f.rgb)) err(`family ${f.id}: rgb must be "r,g,b"`);
  if (typeof f.y !== 'number') err(`family ${f.id}: y must be a number`);
});
for (let i = 1; i < families.length; i++) {
  if (families[i].y <= families[i - 1].y) err(`family ${families[i].id}: y must increase in file order`);
}

// ── genres ────────────────────────────────────────────────────────────────
const genres: Genre[] = [];
const genreFiles = readdirSync(path.join(dataDir, 'genres')).filter((f) => f.endsWith('.json')).sort();
for (const file of genreFiles) {
  const fam = file.replace('.json', '');
  if (!famIds.has(fam)) err(`data/genres/${file}: no family "${fam}" in families.json`);
  const list = read<Genre[]>(`genres/${file}`);
  if (!Array.isArray(list)) { err(`data/genres/${file}: must be a JSON array`); continue; }
  list.forEach((g) => {
    if (g.fam !== fam) err(`genre ${g.id} in ${file} has fam "${g.fam}" (file is ${fam})`);
    genres.push(g);
  });
}

const byId = new Map<string, Genre>();
genres.forEach((g) => {
  const where = `genre "${g.id}"`;
  if (!g.id || !/^[a-z0-9]+$/.test(g.id)) err(`${where}: id must be lowercase letters/digits`);
  if (byId.has(g.id)) err(`${where}: duplicate id`);
  byId.set(g.id, g);
  if (!g.name) err(`${where}: missing name`);
  if (!famIds.has(g.fam)) err(`${where}: unknown fam "${g.fam}"`);
  if (g.fam2 !== undefined) {
    if (!famIds.has(g.fam2)) err(`${where}: unknown fam2 "${g.fam2}"`);
    if (g.fam2 === g.fam) warn(`${where}: fam2 equals fam`);
  }
  if (g.role === 'hybrid' && !g.fam2) warn(`${where}: hybrid without fam2 renders as a plain branch`);
  if (!ROLES.includes(g.role)) err(`${where}: unknown role "${g.role}"`);
  if (typeof g.year !== 'number' || g.year < MIN_YEAR || g.year > MAX_YEAR) err(`${where}: year ${g.year} out of range ${MIN_YEAR}..${MAX_YEAR}`);
  if (g.yOff !== undefined && typeof g.yOff !== 'number') err(`${where}: yOff must be a number`);
  if (g.wellKnown !== undefined && typeof g.wellKnown !== 'boolean') err(`${where}: wellKnown must be true or false`);
  if (!g.def || g.def.length < 40) err(`${where}: def missing or too short`);
  if (!g.why || g.why.length < 30) err(`${where}: why missing or too short`);
  if (!Array.isArray(g.traits) || g.traits.length < 2) err(`${where}: needs at least 2 traits`);
  else g.traits.forEach((t, i) => { if (!t.k || !t.v) err(`${where}: trait ${i} needs k and v`); });
  if (!Array.isArray(g.artists) || g.artists.length < 1) err(`${where}: needs representative artists`);
  if (!Array.isArray(g.albums)) err(`${where}: albums must be an array (may be empty)`);
  else g.albums.forEach((a, i) => { if (!a.t || !a.a) err(`${where}: album ${i} needs t and a`); });
  if (!Array.isArray(g.tracks) || g.tracks.length < 1) err(`${where}: needs representative tracks`);
  else {
    if (g.tracks.length !== 3) warn(`${where}: has ${g.tracks.length} tracks (convention is 3)`);
    g.tracks.forEach((t, i) => { if (!t.t || !t.a) err(`${where}: track ${i} needs t and a`); });
  }
  if (g.tempo !== undefined && !/BPM/.test(g.tempo)) warn(`${where}: tempo "${g.tempo}" does not mention BPM`);
  checkSources(where, g.sources);
});

// ── edges ─────────────────────────────────────────────────────────────────
const edgeKeys = new Set<string>();
const inDeg = new Map<string, number>();
edges.forEach((e, i) => {
  const where = `edge #${i} ${e.from}→${e.to}`;
  if (!byId.has(e.from)) err(`${where}: unknown from id "${e.from}"`);
  if (!byId.has(e.to)) err(`${where}: unknown to id "${e.to}"`);
  if (e.from === e.to) err(`${where}: self-loop`);
  if (!RELS.includes(e.rel)) err(`${where}: unknown rel "${e.rel}"`);
  if (typeof e.strength !== 'number' || e.strength <= 0 || e.strength > 1) err(`${where}: strength must be in (0,1]`);
  if (!e.note || e.note.length < 20) err(`${where}: note missing or too short`);
  checkSources(where, e.sources);
  const key = `${e.from}>${e.to}`;
  if (edgeKeys.has(key)) err(`${where}: duplicate edge (same from/to appears twice)`);
  edgeKeys.add(key);
  inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
  const a = byId.get(e.from), b = byId.get(e.to);
  if (a && b) {
    if (e.rel === 'bridge' && a.fam === b.fam && a.fam2 !== b.fam && b.fam2 !== a.fam) warn(`${where}: bridge edge inside one family`);
    if (b.year < a.year - 5 && e.rel !== 'scene' && e.rel !== 'bridge') warn(`${where}: influence runs backwards in time (${a.year} → ${b.year})`);
  }
});

// Orphans: every genre should have at least one connection (true historical roots may have none incoming).
const touched = new Set<string>();
edges.forEach((e) => { touched.add(e.from); touched.add(e.to); });
genres.forEach((g) => { if (!touched.has(g.id)) err(`genre "${g.id}" has no edges at all`); });
genres.forEach((g) => { if (g.year >= 1900 && !(inDeg.get(g.id) ?? 0)) warn(`genre "${g.id}" (${g.year}) has no predecessors`); });

// ── journeys ──────────────────────────────────────────────────────────────
const jIds = new Set<string>();
journeys.forEach((j) => {
  const where = `journey "${j.id}"`;
  if (jIds.has(j.id)) err(`${where}: duplicate id`);
  jIds.add(j.id);
  if (!j.title || !j.subtitle) err(`${where}: needs title and subtitle`);
  if (!Array.isArray(j.steps) || j.steps.length < 2) err(`${where}: needs at least 2 steps`);
  else j.steps.forEach((s, i) => {
    if (!byId.has(s.id)) err(`${where}: step ${i} references unknown genre "${s.id}"`);
    if (!s.text || s.text.length < 30) err(`${where}: step ${i} text missing or too short`);
    if (i > 0) {
      const p = j.steps[i - 1].id;
      const linked = edgeKeys.has(`${p}>${s.id}`) || edgeKeys.has(`${s.id}>${p}`);
      if (!linked) warn(`${where}: steps ${p} → ${s.id} have no connecting edge, so the trail will not light up between them`);
    }
  });
});

// ── artist index ──────────────────────────────────────────────────────────
Object.entries(artistIndex).forEach(([name, ids]) => {
  if (!Array.isArray(ids) || !ids.length) err(`artist "${name}": must map to a non-empty array of genre ids`);
  else ids.forEach((id) => { if (!byId.has(id)) err(`artist "${name}": unknown genre id "${id}"`); });
});

// ── title-card styles (src/titleStyles.ts) ────────────────────────────────
{
  const known = new Set(genres.map((g) => g.id));
  const seen = new Map<string, string>();
  Object.entries(BY_STYLE).forEach(([style, ids]) => {
    (ids ?? '').split(/\s+/).filter(Boolean).forEach((id) => {
      if (!known.has(id)) err(`titleStyles: "${id}" (style "${style}") is not a genre id`);
      if (seen.has(id)) err(`titleStyles: "${id}" is listed under both "${seen.get(id)}" and "${style}"`);
      seen.set(id, style);
    });
  });
}

// ── gear ──────────────────────────────────────────────────────────────────
const gearIds = new Set<string>();
gear.forEach((x, i) => {
  const where = `gear ${x.id || `#${i}`}`;
  (['id', 'name', 'when', 'def'] as const).forEach((k) => { if (typeof x[k] !== 'string' || !x[k].trim()) err(`${where}: missing ${k}`); });
  if (gearIds.has(x.id)) err(`${where}: duplicate id`);
  gearIds.add(x.id);
  if (!GEAR_KINDS.includes(x.kind)) err(`${where}: unknown kind "${x.kind}"`);
  if (!Array.isArray(x.maker)) err(`${where}: needs its maker, e.g. ["Fender"], or [] for a general type of gear`);
  else if (new Set(x.maker).size !== x.maker.length || x.maker.some((m) => typeof m !== 'string' || !m.trim())) err(`${where}: maker is empty or listed twice`);
  if (x.line !== undefined && (typeof x.line !== 'string' || !x.line.trim())) err(`${where}: line is empty: name the family of models, or leave it out`);
  if (!x.sources) err(`${where}: missing sources`); else checkSources(where, x.sources);
  if (!Array.isArray(x.genres) || !(x.genres.length || x.used?.length)) { err(`${where}: needs at least one genre, under genres or used`); return; }
  const seen = new Set<string>();
  x.genres.forEach((l) => {
    const at = `${where} → ${l.id}`;
    if (!genres.some((g) => g.id === l.id)) err(`${at}: unknown genre`);
    if (seen.has(l.id)) err(`${at}: listed twice`);
    seen.add(l.id);
    if (!l.note || l.note.length < 15) err(`${at}: missing note`);
    if (!l.sources) err(`${at}: missing sources`); else checkSources(at, l.sources);
  });
  // "often used": at least 3 of the surveyed artists, at twice the rate elsewhere or more
  if (x.used && !x.used.length) err(`${where}: used is empty: leave it out`);
  (x.used || []).forEach((l) => {
    const at = `${where} → ${l.id} (used)`, sv = survey[l.id];
    if (seen.has(l.id)) err(`${at}: listed twice`);
    seen.add(l.id);
    if (!sv) { err(`${at}: no such genre in gear-survey.json`); return; }
    if (new Set(l.by.map((b) => b.a)).size !== l.by.length) err(`${at}: an artist is listed twice`);
    l.by.forEach((b) => {
      if (!sv.artists.includes(b.a)) err(`${at}: ${b.a} is not among the artists surveyed`);
      if (!b.q === !b.pic) err(`${at}: ${b.a} needs either the passage (q) or what the picture shows (pic)`);
      checkSources(`${at} ${b.a}`, [{ t: b.t, u: b.u, q: b.q ?? `the picture shows the ${b.pic}` }]);
    });
    if (l.by.length < 3) err(`${at}: needs at least 3 artists`);
    if (!(l.elsewhere >= 0) || l.by.length / sv.artists.length < 2 * l.elsewhere / sv.elsewhere.of) err(`${at}: not used at twice the rate elsewhere`);
  });
});

// One spelling per maker, and a family of models (line) holds two pieces or more of one maker.
const spelled = new Map<string, string>();
const makersOf = (x: Gear) => Array.isArray(x.maker) ? x.maker.filter((m) => typeof m === 'string') : [];
gear.flatMap(makersOf).forEach((m) => {
  const k = m.toLowerCase().replace(/[^a-z0-9]/g, '');
  if ((spelled.get(k) ?? m) !== m) err(`gear: the maker "${m}" is also written "${spelled.get(k)}"`);
  spelled.set(k, m);
});
new Set(gear.map((x) => x.line).filter((l) => l !== undefined)).forEach((l) => {
  const all = gear.filter((x) => x.line === l);
  if (all.length < 2 || !makersOf(all[0]).some((m) => all.every((x) => makersOf(x).includes(m)))) err(`gear line "${l}": needs two pieces or more, all of one maker`);
});

// A surveyed artist is an entry in the artist index, so gear, artist and genre hold together. A note in brackets or two
// names for one act are allowed: "Vince Clarke (Yazoo, Erasure)" is Vince Clarke, "Joy Division / New Order" both.
const indexed = (a: string) => !!artistIndex[a] || a.replace(/\s*\([^)]*\)/g, '').split(' / ').every((n) => artistIndex[n.trim()]);

Object.entries(survey).forEach(([id, sv]) => {
  sv.artists.filter((a) => !indexed(a)).forEach((a) => err(`gear survey ${id}: ${a} is not in data/artist-index.json; add them under their genre`));
  if (!genres.some((g) => g.id === id)) err(`gear survey ${id}: unknown genre`);
  if (!(sv.elsewhere?.of > 0) || !sv.elsewhere.what || !sv.elsewhere.how) err(`gear survey ${id}: needs what it was compared with (elsewhere: of, what, how)`);
  const names = sv.elsewhere.artists, all = [...sv.artists, ...(names || []), ...(sv.elsewhere.leftOut || [])];
  if (new Set(all).size !== all.length) err(`gear survey ${id}: an artist is listed twice`);
  if (names && names.length !== sv.elsewhere.of) err(`gear survey ${id}: names ${names.length} other artists, not ${sv.elsewhere.of}`);
  if (!gear.some((x) => x.used?.some((l) => l.id === id))) warn(`gear survey ${id}: no gear is listed as often used there`);
});

// ── ids: they are addresses, so none may vanish or change hands ─────────────
(['genres', 'gear'] as const).forEach((kind) => {
  const now = new Set((kind === 'genres' ? genres : gear).map((x) => x.id)), out = ledger.retired[kind], one = kind === 'genres' ? 'genre' : 'gear';
  const known = new Set([...ledger[kind], ...Object.keys(out)]);
  now.forEach((id) => {
    if (!/^[a-z0-9]+$/.test(id)) err(`${one} ${id}: an id is lowercase letters and digits only, it is part of a web address`);
    if (id in out) err(`${one} ${id}: this id was retired and cannot be used again`);
    else if (!known.has(id)) err(`${one} ${id}: new id, add it to "${kind}" in data/ids.json (merge-additions.mjs does)`);
  });
  ledger[kind].forEach((id) => { if (!now.has(id)) err(`${one} ${id}: this id has been published and is gone. Put it back, or move it to "retired" in data/ids.json with the id that takes its place (null if none does)`); });
  if (new Set(ledger[kind]).size !== ledger[kind].length) err(`data/ids.json: an id is twice in "${kind}"`);
  Object.entries(out).forEach(([id, to]) => { if (to !== null && !now.has(to)) err(`${one} ${id}: retired in favour of "${to}", which does not exist`); });
});

// ── gear review: every genre added since December 2026 has had its gear looked for ─────────────────────────────
const filed = new Map<string, Set<string>>();
gear.forEach((x) => [...(x.genres || []), ...(x.used || [])].forEach((l) => filed.set(l.id, (filed.get(l.id) ?? new Set()).add(x.name))));
const isDay = (d: string) => /^\d{4}-\d\d-\d\d$/.test(d) && new Date(`${d}T00:00:00Z`).toJSON()?.slice(0, 10) === d && d >= '2026-12-01' && Date.parse(d) < Date.now() + 864e5;
Object.entries(review.genres).forEach(([id, r]) => {
  const at = `gear review ${id}`;
  if (!byId.has(id)) err(`${at}: unknown genre`);
  if (r.on !== undefined && !isDay(r.on)) err(`${at}: on must be the day it was searched, YYYY-MM-DD, and not in the future`);
  if (r.on && !filed.has(id) && (r.note ?? '').length < 25) err(`${at}: no gear is filed there, so the note must say what was searched and why nothing was`);
  if (r.on === undefined && !r.leftOut?.length) err(`${at}: needs the day it was searched (on) or what was left out (leftOut)`);
  (r.leftOut || []).forEach((l) => {
    if (!l.gear || (l.why ?? '').length < 15) err(`${at}: "${l.gear}" needs a reason (why)`);
    if (filed.get(id)?.has(l.gear)) err(`${at}: ${l.gear} is filed for this genre, so it cannot also be left out`);
  });
  if (r.leftOut && new Set(r.leftOut.map((l) => l.gear)).size !== r.leftOut.length) err(`${at}: a piece is left out twice`);
});
Object.keys(survey).forEach((id) => { if (!review.genres[id]?.on) err(`gear survey ${id}: needs the day it was done, in gear-review.json`); });
/** Genres on that list when it was made. */
const NOT_SEARCHED = 260;
if (review.notSearched.length > NOT_SEARCHED) err(`gear-review.json: notSearched is for genres from before December 2026 and only gets shorter; search the gear of a new genre instead`);
if (new Set(review.notSearched).size !== review.notSearched.length) err('gear-review.json: a genre is twice in notSearched');
review.notSearched.forEach((id) => { if (!byId.has(id)) err(`gear-review.json: notSearched names an unknown genre "${id}"`); });
genres.forEach((g) => {
  const waits = review.notSearched.includes(g.id), done = !!review.genres[g.id]?.on;
  if (!waits && !done) err(`genre ${g.id}: its gear has not been looked for. Do it now (docs/gear-research.md) and record it in data/gear-review.json, also if nothing was found`);
  if (waits && done) err(`genre ${g.id}: its gear was searched on ${review.genres[g.id].on}, so take it off notSearched in data/gear-review.json`);
});

// ── sources ───────────────────────────────────────────────────────────────
const bare = { genres: genres.filter((g) => !g.sources).length, links: edges.filter((e) => !e.sources).length };
(['genres', 'links'] as const).forEach((k) => {
  if (bare[k] > UNSOURCED[k]) err(`${bare[k]} ${k} have no sources, ${bare[k] - UNSOURCED[k]} more than the ${UNSOURCED[k]} from before sources were kept: add \`sources\` to the new ones`);
  else if (bare[k] < UNSOURCED[k]) warn(`${bare[k]} ${k} have no sources: lower UNSOURCED.${k} in scripts/validate-data.ts from ${UNSOURCED[k]} to ${bare[k]}`);
});

// ── report ────────────────────────────────────────────────────────────────
const summary = `${families.length} families · ${genres.length} genres · ${edges.length} edges · ${journeys.length} journeys · ${Object.keys(artistIndex).length} indexed artists · ${gear.length} gear · gear searched in ${genres.filter((g) => review.genres[g.id]?.on).length} genres · sources on ${genres.length - bare.genres} genres, ${edges.length - bare.links} links`;
if (warnings.length && process.env.QUIET !== '1') {
  console.log(`\n${warnings.length} warning(s):`);
  warnings.forEach((w) => console.log('  ⚠ ' + w));
}
if (errors.length) {
  console.error(`\n${errors.length} error(s):`);
  errors.forEach((e) => console.error('  ✖ ' + e));
  console.error(`\nvalidate-data: FAILED (${summary})`);
  process.exit(1);
}
console.log(`\nvalidate-data: OK — ${summary}`);
