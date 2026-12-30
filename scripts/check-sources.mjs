#!/usr/bin/env node
// Opens every source page recorded in data/ and checks that the passage quoted from it (`q`) is really there.
// Reads only. Needs the network, so it is not part of `npm run validate`.
//
//   node scripts/check-sources.mjs                     every source
//   node scripts/check-sources.mjs grunge              one genre, the links into or out of it and the gear tied to it
//   node scripts/check-sources.mjs tr808               one piece of gear
//   node scripts/check-sources.mjs --since origin/main only records whose sources, note or date differ from that ref
//
// Pages on one site are fetched one after another (Wikipedia refuses parallel requests), sites side by side.
// Prints one line per source: ok, MISSING (the page opened and the passage is not on it) or UNREADABLE (the site
// refused the script; open the page by hand). Exits 1 if any passage is missing or, with
// --since, if a new genre, link or piece of gear has no sources.
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const at = args.indexOf('--since');
const since = at >= 0 ? args.splice(at, 2)[1] : null;
if (at >= 0 && !since) { console.error('--since needs a git ref'); process.exit(2); }
const only = args[0];

const FILES = ['data/edges.json', 'data/gear.json', ...readdirSync(path.join(root, 'data/genres')).sort().map((f) => `data/genres/${f}`)];
const load = (read) => {
  const m = new Map();
  for (const f of FILES) {
    let list = [];
    try { list = JSON.parse(read(f)); } catch (e) { if (!since) throw e; }
    for (const r of list) {
      m.set(r.from ? `${r.from} → ${r.to}` : r.kind ? `gear ${r.id}` : r.id, r);
      if (r.kind) for (const l of r.genres) m.set(`gear ${r.id} → ${l.id}`, { ...l, id: undefined, gear: r.id, genre: l.id });
      // "often used": one source per artist. A picture has no passage, so its page only has to name the artist.
      if (r.kind) for (const l of r.used || []) for (const b of l.by) m.set(`gear ${r.id} → ${l.id} (${b.a})`, { gear: r.id, genre: l.id, sources: [{ ...b, q: b.q || b.a }] });
    }
  }
  return m;
};
const now = load((f) => readFileSync(path.join(root, f), 'utf8'));
let keep = [...now];
if (only) {
  if (!now.has(only) && !now.has(`gear ${only}`)) { console.error(`no genre or gear "${only}"`); process.exit(2); }
  keep = keep.filter(([, r]) => [r.id, r.from, r.to, r.gear, r.genre].includes(only));
}
let bare = 0; // new records without sources
if (since) {
  try { execFileSync('git', ['rev-parse', '--verify', '-q', `${since}^{commit}`], { cwd: root, stdio: 'ignore' }); }
  catch { console.error(`no git ref "${since}"`); process.exit(2); }
  const then = load((f) => execFileSync('git', ['show', `${since}:${f}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }));
  const sig = (r) => r && JSON.stringify([r.sources, r.note, r.year, r.when, r.kind && r.def]);
  keep = keep.filter(([k, r]) => sig(r) !== sig(then.get(k)));
  for (const [k, r] of keep) if (!r.sources) { console.log(`${then.has(k) ? 'no source  ' : 'NO SOURCE  '} ${k}${then.has(k) ? '' : '  (new: it needs one)'}`); if (!then.has(k)) bare++; }
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', hellip: '...' };
const plain = (s) => s
  .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<sup\b[\s\S]*?<\/sup>/gi, '') // footnote marks
  .replace(/<\/?(p|div|br|li|h\d|td|tr|section)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, '');
const norm = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
  .replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, '-').replace(/…/g, '...')
  .replace(/\s+/g, ' ').trim().toLowerCase();

const pages = new Map(); // address → [{ key, q }]
for (const [key, r] of keep) for (const s of r.sources || []) pages.set(s.u, [...(pages.get(s.u) || []), { key, q: s.q }]);
const hosts = new Map();
for (const u of pages.keys()) { const h = new URL(u).host; hosts.set(h, [...(hosts.get(h) || []), u]); }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** A PDF is read with pdftotext (poppler-utils). Where that is not installed, the page counts as unreadable. */
async function pdf(r) {
  const input = Buffer.from(await r.arrayBuffer());
  try { return { text: norm(execFileSync('pdftotext', ['-', '-'], { input, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['pipe', 'pipe', 'ignore'] })) }; }
  catch (e) { return { why: e.code === 'ENOENT' ? 'a PDF, and pdftotext is not installed' : 'a PDF that pdftotext cannot read' }; }
}
async function fetchPage(u) {
  let why = '';
  for (let i = 0; i < 3; i++) {
    if (i) await wait(3000);
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; source-check)' } });
      if (r.ok && /\bpdf\b/i.test(r.headers.get('content-type') || '')) return await pdf(r);
      if (r.ok) return { text: norm(plain(await r.text())) };
      why = `HTTP ${r.status}`;
      if (r.status !== 429 && r.status < 500) break;
    } catch (e) { why = e.cause?.code || e.name; }
  }
  return { why };
}
const n = { ok: 0, missing: 0, unreadable: 0 };
await Promise.all([...hosts.values()].map(async (list) => {
  for (const u of list) {
    const { text, why } = await fetchPage(u);
    for (const { key, q } of pages.get(u)) {
      const res = text === undefined ? 'unreadable' : norm(q).split(' ... ').every((part) => text.includes(part)) ? 'ok' : 'missing';
      n[res]++;
      console.log(`${(res === 'ok' ? 'ok' : res.toUpperCase()).padEnd(11)} ${key}  ${u}${why ? `  (${why})` : ''}`);
    }
    await wait(400);
  }
}));
console.log(`\n${n.ok} ok · ${n.missing} missing · ${n.unreadable} unreadable, on ${pages.size} pages`);
process.exit(n.missing || bare ? 1 : 0);
