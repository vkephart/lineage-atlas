// Suggests links that may be missing from data/edges.json. Reads data/ and prints; it never changes data/.
//
//   node scripts/suggest-links.mjs                    the whole atlas, best 40
//   node scripts/suggest-links.mjs ukgarage           one genre (id, name or aka), best 15
//   node scripts/suggest-links.mjs --top 100 --json   more of them, as JSON
//   node scripts/suggest-links.mjs --check            how well the score finds links it was not shown
//   node scripts/suggest-links.mjs --refresh-wikidata fetch Wikidata's genre links again (scripts/wikidata-genre-links.json)
//
// A suggestion is a reason to look, not a finding: the score says "pairs like this one are usually linked here". Many
// strong pairs are left unlinked on purpose because a genre between them carries the descent; those say "descends already".
// Research a link as CLAUDE.md asks before adding it, and add it with the layout check: links decide disc size and seating.
//
// Evidence for a pair, weighed by a logistic model fitted on the links the atlas already has:
//   wording    how alike the two panels read (TF-IDF over definition, why and traits)
//   named      one panel names the other genre, in its definition/why or elsewhere
//   artists    artists filed under both, an artist filed under few genres counting for more
//   wikidata   Wikidata states a relation between the two (subclass of, influenced by, based on, part of)
//   neighbours genres linked to both, a genre with few links counting for more
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(here, '..', 'data');
const wdFile = path.join(here, 'wikidata-genre-links.json');
const rd = (p) => JSON.parse(readFileSync(path.join(dataDir, p), 'utf8'));

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const topAt = args.indexOf('--top');
const target = args.find((a, i) => !a.startsWith('--') && (topAt < 0 || i !== topAt + 1));

const genres = readdirSync(path.join(dataDir, 'genres')).filter((f) => f.endsWith('.json')).sort().flatMap((f) => rd(`genres/${f}`));
const edges = rd('edges.json');
const artistIndex = rd('artist-index.json');
const N = genres.length;
const at = new Map(genres.map((g, i) => [g.id, i]));

const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u2010-\u2015]/g, '-');
const bare = (s) => s.replace(/\s*\(.*?\)/g, '').trim();
const namesOf = (g) => [g.name, ...(g.name.includes(' / ') ? g.name.split(' / ') : []), ...(g.aka || '').split(/ · | \/ /)].map((s) => s.trim()).filter(Boolean);

// ── Wikidata ──────────────────────────────────────────────────────────────
const WD_REL = { P279: 'subclass of', P737: 'influenced by', P144: 'based on', P361: 'part of' };
// Where the name alone finds the wrong entry or none (null: Wikidata has no entry for this genre).
const WD_PIN = { edmtrap: 'Q47781397', trap: 'Q2913982', glammetal: 'Q188539', ozpubpunk: null, postpunkrevival: 'Q1899347', renpoly: 'Q201405', spirituals: 'Q212024' };
async function refreshWikidata() {
  const ask = async (query) => {
    const r = await fetch('https://query.wikidata.org/sparql', {
      method: 'POST', body: new URLSearchParams({ query }),
      headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'genre-link-suggester/1.0' },
    });
    if (!r.ok) throw new Error(`Wikidata answered ${r.status}`);
    return (await r.json()).results.bindings;
  };
  const q = (u) => u.split('/').pop();
  const key = (s) => fold(bare(s)).replace(/&/g, 'and').replace(/\bmusic\b/g, '').replace(/[^a-z0-9]/g, '');
  const labels = await ask('SELECT ?g ?l (GROUP_CONCAT(DISTINCT ?a;separator="|") AS ?as) WHERE { ?g wdt:P31 wd:Q188451; rdfs:label ?l FILTER(lang(?l)="en") OPTIONAL{?g skos:altLabel ?a FILTER(lang(?a)="en")} } GROUP BY ?g ?l');
  const links = await ask(`SELECT ?g ?p ?o WHERE { VALUES ?p { ${Object.keys(WD_REL).map((p) => 'wdt:' + p).join(' ')} } ?g wdt:P31 wd:Q188451; ?p ?o }`);
  const num = (r) => +q(r.g.value).slice(1);
  labels.sort((a, b) => num(a) - num(b)); // the oldest entry wins a shared name
  const main = new Map(), alt = new Map();
  for (const r of labels) {
    const e = [q(r.g.value), r.l.value], k = key(r.l.value);
    if (!main.has(k)) main.set(k, e);
    for (const a of (r.as?.value || '').split('|')) if (a && !alt.has(key(a))) alt.set(key(a), e);
  }
  // The atlas name as Wikidata's label, then as one of its aliases, then the atlas's other names as its label.
  const match = {}, owner = new Map(), entry = new Map(labels.map((r) => [q(r.g.value), r.l.value]));
  for (const [id, wq] of Object.entries(WD_PIN)) if (wq && at.has(id)) { match[id] = [wq, entry.get(wq)]; owner.set(wq, id); }
  for (const step of [(g) => main.get(key(g.name)), (g) => alt.get(key(g.name)), (g) => namesOf(g).map((n) => main.get(key(n))).find(Boolean)])
    for (const g of genres) {
      if (match[g.id] || g.id in WD_PIN) continue;
      const m = step(g);
      if (m && !owner.has(m[0])) { match[g.id] = m; owner.set(m[0], g.id); }
    }
  const out = links.map((r) => [owner.get(q(r.o.value)), owner.get(q(r.g.value)), q(r.p.value)])
    .filter(([a, b]) => a && b && a !== b).sort((a, b) => a.join().localeCompare(b.join()));
  const body = '{\n"note": "Fetched by scripts/suggest-links.mjs --refresh-wikidata from Wikidata (CC0). match: atlas id -> entry, by name, with a few pinned by hand (WD_PIN). links: [older/parent, younger/child, property].",\n'
    + `"fetched": "${new Date().toISOString().slice(0, 10)}",\n"match": {\n${Object.entries(match).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n},\n"links": [\n${out.map((l) => JSON.stringify(l)).join(',\n')}\n]\n}\n`;
  writeFileSync(wdFile, body);
  console.log(`${Object.keys(match).length} of ${N} genres matched, ${out.length} links among them`);
}
if (flag('--refresh-wikidata')) { await refreshWikidata(); process.exit(0); }
const wd = existsSync(wdFile) ? JSON.parse(readFileSync(wdFile, 'utf8')) : { links: [] };

// ── evidence ──────────────────────────────────────────────────────────────
const pk = (i, j) => (i < j ? i * N + j : j * N + i);
const linked = new Set(edges.map((e) => pk(at.get(e.from), at.get(e.to))));
const adj = genres.map(() => new Set());
edges.forEach((e) => { const a = at.get(e.from), b = at.get(e.to); adj[a].add(b); adj[b].add(a); });

// wording. Genre names are left in: "a slower techno" is evidence too.
const STOP = new Set('the and with its that from for into over than but not their this are was one music sound genre style which where who when what also more most often'.split(' '));
const bags = genres.map((g) => {
  const m = new Map();
  const text = [g.def, g.why, ...g.traits.filter((t) => t.k !== 'Scene / context').map((t) => t.v)].join(' ');
  for (const w of fold(text).split(/[^a-z0-9-]+/)) if (w.length > 2 && !STOP.has(w)) m.set(w, (m.get(w) || 0) + 1);
  return m;
});
const df = new Map();
bags.forEach((m) => m.forEach((_, w) => df.set(w, (df.get(w) || 0) + 1)));
const vecs = bags.map((m) => {
  const v = new Map(); let s = 0;
  m.forEach((c, w) => { const x = (1 + Math.log(c)) * Math.log(N / df.get(w)); v.set(w, x); s += x * x; });
  s = Math.sqrt(s) || 1; v.forEach((x, w) => v.set(w, x / s));
  return v;
});
const wording = (i, j) => { let s = 0; const words = []; vecs[i].forEach((x, w) => { const y = vecs[j].get(w); if (y) { s += x * y; words.push([x * y, w]); } }); return { s, words }; };

// named. Names that are also everyday words in these texts say nothing ("a hardcore scene", "minimal", "underground").
const COMMON = new Set(['underground', 'minimal', 'hardcore', 'rave', 'wobble', 'son', 'goa', 'rio', 'diy', 'edm', 'urbano latino', 'instrumental beats', 'soundtrack', 'cinematic', 'drag',
  'metal', 'swing', 'experimental', 'classical', 'drone', 'glitch', 'rage', 'jerk', 'ambient', 'industrial', 'lo-fi', 'lofi', 'low-fi', 'country', 'folk', 'opera', 'techno body music', 'home recording', 'beat', 'sample collage', 'dream rock', 'bass music', 'minimalism', 'slack rock']);
const lex = [];
genres.forEach((g, i) => new Set(namesOf(g).map((n) => fold(n))).forEach((n) => { if (n.length > 2 && !COMMON.has(n) && !/^\d+$/.test(n)) lex.push([n, i]); }));
lex.sort((a, b) => b[0].length - a[0].length); // longest first, each match blanked: "acid house" is not also "house"
const lexRe = lex.map(([n, i]) => [new RegExp(`(?<![\\p{L}\\p{N}-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ -]/g, '[ -]')}(?![\\p{L}\\p{N}-])`, 'gu'), i]);
/** Genres named in a text, each with the words around the first mention. */
const scan = (text) => {
  let t = fold(text); const found = new Map();
  for (const [re, i] of lexRe) t = t.replace(re, (m, pos) => {
    if (!found.has(i)) {
      const from = Math.max(0, pos - 45), to = pos + m.length + 30;
      let q = text.slice(from, to);
      if (from > 0) q = '…' + q.replace(/^\S*\s/, '');
      if (to < text.length) q = q.replace(/\s\S*$/, '') + '…';
      found.set(i, q);
    }
    return '#'.repeat(m.length); // same length, so positions still fit the text
  });
  return found;
};
const namedCore = genres.map((g) => scan(`${g.def} ${g.why}`));
const namedElse = genres.map((g) => scan([g.tempoNote || '', ...g.traits.map((t) => t.v), ...g.tracks.map((t) => t.why || '')].join(' ')));

// artists
const acts = new Map(); // folded name -> { name, in: Set of genres }
const act = (name, i) => { const k = fold(name); if (!acts.has(k)) acts.set(k, { name, in: new Set() }); acts.get(k).in.add(i); };
genres.forEach((g, i) => g.artists.forEach((a) => act(a, i)));
Object.entries(artistIndex).forEach(([a, ids]) => ids.forEach((id) => act(a, at.get(id))));
const shared = new Map();
acts.forEach(({ name, in: s }) => { const l = [...s]; l.forEach((i, x) => l.slice(x + 1).forEach((j) => { const k = pk(i, j); if (!shared.has(k)) shared.set(k, []); shared.get(k).push([1 / Math.log2(1 + l.length), name]); })); });

const wdLinks = new Map();
wd.links.forEach(([a, b, p]) => { if (!at.has(a) || !at.has(b)) return; const k = pk(at.get(a), at.get(b)); if (!wdLinks.has(k)) wdLinks.set(k, []); wdLinks.get(k).push([a, b, p]); });

const via = (i, j) => [...adj[i]].filter((k) => adj[j].has(k));
const descent = new Set(edges.filter((e) => e.rel !== 'scene' && e.rel !== 'bridge').map((e) => `${e.from}>${e.to}`));
/** Genres that already carry a line of descent from a to b. */
const between = (a, b) => via(a, b).filter((k) => descent.has(`${genres[a].id}>${genres[k].id}`) && descent.has(`${genres[k].id}>${genres[b].id}`));
const FEATURES = ['wording', 'namedCore', 'namedElse', 'artists', 'wikidata', 'neighbours', 'years', 'family'];
function features(i, j) {
  const a = genres[i], b = genres[j], k = pk(i, j);
  const fams = new Set([a.fam, a.fam2].filter(Boolean));
  return [
    wording(i, j).s * 10,
    +(namedCore[i].has(j) || namedCore[j].has(i)),
    +(namedElse[i].has(j) || namedElse[j].has(i)),
    Math.sqrt((shared.get(k) || []).reduce((s, x) => s + x[0], 0)),
    +wdLinks.has(k),
    via(i, j).reduce((s, x) => s + 1 / Math.log(1 + adj[x].size), 0),
    Math.min(Math.abs(a.year - b.year), 60) / 20,
    +(fams.has(b.fam) || (b.fam2 !== undefined && fams.has(b.fam2))),
  ];
}
const pairs = [];
for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) pairs.push({ i, j, x: features(i, j), y: +linked.has(pk(i, j)) });

// ── model: logistic regression, Newton steps with a small ridge ───────────
function fit(rows, cols) {
  const d = cols.length + 1, w = new Array(d).fill(0);
  for (let it = 0; it < 12; it++) {
    const g = w.map((v, c) => (c ? -0.5 * v : 0)), H = w.map((_, r) => w.map((__, c) => (r === c ? 0.5 : 0)));
    for (const { x, y } of rows) {
      const v = [1, ...cols.map((c) => x[c])];
      const p = 1 / (1 + Math.exp(-v.reduce((s, q, c) => s + q * w[c], 0))), h = p * (1 - p);
      for (let r = 0; r < d; r++) { g[r] += (y - p) * v[r]; for (let c = 0; c < d; c++) H[r][c] += h * v[r] * v[c]; }
    }
    for (let c = 0; c < d; c++) { // solve H·step = g in place
      let p = c; for (let r = c + 1; r < d; r++) if (Math.abs(H[r][c]) > Math.abs(H[p][c])) p = r;
      [H[c], H[p]] = [H[p], H[c]]; [g[c], g[p]] = [g[p], g[c]];
      for (let r = 0; r < d; r++) if (r !== c) { const f = H[r][c] / H[c][c]; for (let k = c; k < d; k++) H[r][k] -= f * H[c][k]; g[r] -= f * g[c]; }
    }
    w.forEach((_, c) => { w[c] += g[c] / H[c][c]; });
  }
  return w;
}
const score = (w, cols, x) => 1 / (1 + Math.exp(-(w[0] + cols.reduce((s, c, n) => s + w[n + 1] * x[c], 0))));
const ALL = FEATURES.map((_, c) => c);

if (flag('--check')) {
  // Five folds: each pair is scored by a model that was not told whether that pair is linked.
  const test = (cols) => {
    const out = [];
    for (let f = 0; f < 5; f++) {
      const inFold = (p) => (p.i * 7919 + p.j * 104729) % 5 === f;
      const w = fit(pairs.filter((p) => !inFold(p)), cols);
      pairs.filter(inFold).forEach((p) => out.push([score(w, cols, p.x), p.y]));
    }
    return out.sort((a, b) => b[0] - a[0]);
  };
  const total = linked.size;
  const line = (name, cols) => { const o = test(cols); const h = (k) => o.slice(0, k).reduce((s, p) => s + p[1], 0); console.log(name.padEnd(22), [100, 300, 1000].map((k) => `${Math.round((100 * h(k)) / k)}%`.padStart(8)).join(''), `${Math.round((100 * h(3000)) / total)}%`.padStart(14)); };
  console.log(`${total} linked pairs of ${pairs.length} (${((100 * total) / pairs.length).toFixed(1)}%). Share already linked among the best-scored:`);
  console.log(''.padEnd(22), ['top 100', 'top 300', 'top 1000'].map((s) => s.padStart(8)).join(''), 'links in 3000'.padStart(14));
  line('all evidence', ALL);
  line('without neighbours', ALL.filter((c) => c !== 5));
  FEATURES.slice(0, 6).forEach((n, c) => line(`${n} alone`, [c]));
  const w = fit(pairs, ALL); console.log('\nweights', FEATURES.map((n, c) => `${n} ${w[c + 1].toFixed(2)}`).join(', '));
  process.exit(0);
}

const w = fit(pairs, ALL);
let pool = pairs.filter((p) => !p.y);
let top = 40;
if (target) {
  const q = fold(target);
  const i = genres.findIndex((g) => g.id === q) >= 0 ? genres.findIndex((g) => g.id === q) : genres.findIndex((g) => namesOf(g).some((n) => fold(n) === q));
  if (i < 0) { console.error(`no genre "${target}"`); process.exit(2); }
  pool = pool.filter((p) => p.i === i || p.j === i); top = 15;
}
if (topAt >= 0) top = +args[topAt + 1];
const res = pool.map((p) => ({ ...p, s: score(w, ALL, p.x) })).sort((a, b) => b.s - a.s).slice(0, top).map(({ i, j, s }) => {
  const [a, b] = genres[i].year <= genres[j].year ? [i, j] : [j, i]; // older first: the likely direction
  const A = genres[a], B = genres[b], k = pk(i, j), ev = [];
  const says = (x, y, set, where) => set[x].has(y) && ev.push(`${genres[x].name}'s ${where} names it: “${set[x].get(y)}”`);
  if (!says(a, b, namedCore, 'definition')) says(a, b, namedElse, 'panel');
  if (!says(b, a, namedCore, 'definition')) says(b, a, namedElse, 'panel');
  const sh = (shared.get(k) || []).sort((x, y) => y[0] - x[0]).map((x) => x[1]);
  if (sh.length) ev.push(`${sh.length} shared artist${sh.length > 1 ? 's' : ''}: ${sh.slice(0, 5).join(', ')}${sh.length > 5 ? '…' : ''}`);
  const says2 = new Set((wdLinks.get(k) || []).map(([from, to, p]) => `Wikidata: ${genres[at.get(to)].name} ${WD_REL[p]} ${genres[at.get(from)].name}`));
  ev.push(...says2);
  const wo = wording(i, j);
  if (wo.s >= 0.1) ev.push(`similar wording: ${wo.words.sort((x, y) => y[0] - x[0]).slice(0, 5).map((x) => x[1]).join(', ')}`);
  return { from: A.id, to: B.id, fromName: A.name, toName: B.name, fromYear: A.year, toYear: B.year, score: +s.toFixed(3), evidence: ev, descends: between(a, b).map((x) => genres[x].name), sharedNeighbours: via(i, j).map((x) => genres[x].name) };
});
if (flag('--json')) console.log(JSON.stringify(res, null, 1));
else res.forEach((r, n) => {
  const some = (l) => l.slice(0, 6).join(', ') + (l.length > 6 ? ` and ${l.length - 6} more` : '');
  const now = r.descends.length ? `descends already through ${some(r.descends)}` : r.sharedNeighbours.length ? `no line of descent; both link to ${some(r.sharedNeighbours)}` : 'no genre between them';
  console.log([`${String(n + 1).padStart(3)}. ${r.fromName} (${r.fromYear}) → ${r.toName} (${r.toYear})  score ${Math.round(r.score * 100)}`, ...r.evidence, now].join('\n       ') + '\n');
});
