#!/usr/bin/env node
// Finds out which gear belongs to a genre. The method, and what it has got wrong before, is in docs/gear-research.md.
//
//   node scripts/gear.mjs status                  how many genres have had their gear searched, and which are next
//   node scripts/gear.mjs status grunge           one genre: what is filed, what was left out, and leads from the genres it
//                                                 is linked to
//   node scripts/gear.mjs status --family hiphop  one family
//   node scripts/gear.mjs status --since origin/main   genres new or changed since that ref whose gear was not searched
//   node scripts/gear.mjs start <genre> <folder>  begins a survey: writes folder/survey.json for you to fill in
//   node scripts/gear.mjs fetch <folder>          downloads the pages it names (politely, once each)
//   node scripts/gear.mjs scan <folder>           counts every piece of gear in the atlas over those pages: candidates only
//   node scripts/gear.mjs read <folder> <gear>    writes every match, in its context, to folder/read-<gear>.json, to be judged
//   node scripts/gear.mjs read <folder> <id> "<words>"   the same for a piece the atlas lacks, or with more words (a regex)
//   node scripts/gear.mjs file <folder>           turns the judged matches into folder/additions.json for merge-additions.mjs
//
// The folder is a workspace outside the repository: pages are not ours to publish. Only `status` works without one, and
// nothing here writes to data/. Behind a proxy (a cloud session) put NODE_USE_ENV_PROXY=1 in front of `fetch`.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
const rd = (p) => json(path.join(root, 'data', p));
const save = (f, v) => writeFileSync(f, JSON.stringify(v, null, 2) + '\n');
const die = (m) => { console.error(m); process.exit(2); };

const families = rd('families.json');
const genres = readdirSync(path.join(root, 'data/genres')).flatMap((f) => rd(`genres/${f}`));
const byId = new Map(genres.map((g) => [g.id, g]));
const edges = rd('edges.json'), gear = rd('gear.json'), survey = rd('gear-survey.json'), review = rd('gear-review.json');
const [cmd, a1, a2, a3] = process.argv.slice(2);

const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[‘’]/g, "'").replace(/[‐-―]/g, '-');
const links = (id) => edges.filter((e) => e.from === id || e.to === id);
const gearOf = (id) => gear.flatMap((x) => [...x.genres.filter((l) => l.id === id).map(() => ({ x, how: 'key' })), ...(x.used || []).filter((l) => l.id === id).map((l) => ({ x, how: `used by ${l.by.length} of ${survey[id].artists.length}` }))]);
const state = (id) => (review[id]?.on ? 'searched' : gearOf(id).length ? 'some' : 'none');

// ── status ────────────────────────────────────────────────────────────────
function status(what, fam) {
  if (what === '--since') {
    if (!fam) die('--since needs a git ref');
    const show = (f) => { try { return JSON.parse(execFileSync('git', ['show', `${fam}:data/genres/${f}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { return die(`no git ref "${fam}", or no data in it`); } };
    const then = new Map(readdirSync(path.join(root, 'data/genres')).flatMap(show).map((g) => [g.id, g]));
    const sig = (g) => g && JSON.stringify([g.name, g.year, g.def, g.why, g.traits, g.artists]);
    const changed = genres.filter((g) => sig(g) !== sig(then.get(g.id))), open = changed.filter((g) => !review[g.id]?.on);
    console.log(`${changed.length} genres new or changed since ${fam}, ${open.length} without a gear search`);
    open.forEach((g) => console.log(`  ${g.id.padEnd(20)} ${g.name}${then.has(g.id) ? '' : ' (new)'}`));
    return;
  }
  if (what === '--family') return status(fam || '?', true);
  if (what && byId.has(what) && fam !== true) {
    const g = byId.get(what), on = review[what]?.on, own = gearOf(what);
    console.log(`${g.name} (${g.year}) · ${on ? `gear searched on ${on}` : 'gear not searched yet'}`);
    own.forEach(({ x, how }) => console.log(`  filed     ${x.name} (${how})`));
    (review[what]?.leftOut || []).forEach((l) => console.log(`  left out  ${l.gear}: ${l.why}${l.count ? ` (${l.count})` : ''}`));
    if (review[what]?.note) console.log(`  note      ${review[what].note}`);
    // what its neighbours on the map use: somewhere to start, not evidence
    const lead = new Map(), have = new Set(own.map((o) => o.x.id));
    links(what).forEach((e) => {
      const n = e.from === what ? e.to : e.from;
      gearOf(n).forEach(({ x }) => { if (!have.has(x.id)) { const l = lead.get(x.id) || { x, w: 0, via: [] }; l.w += e.strength * (e.rel === 'scene' ? 0.5 : 1); l.via.push(byId.get(n).name); lead.set(x.id, l); } });
    });
    const top = [...lead.values()].sort((a, b) => b.w - a.w).slice(0, 15);
    if (top.length) { console.log('  leads from the genres it is linked to (look them up; none is a finding):'); top.forEach((l) => console.log(`    ${l.x.id.padEnd(18)} ${l.x.name} · ${l.via.join(', ')}`)); }
    return;
  }
  const list = genres.filter((g) => !what || g.fam === what);
  if (!list.length) die(`no genre or family "${what}"`);
  const n = (l, s) => l.filter((g) => state(g.id) === s).length;
  console.log(`${n(list, 'searched')} genres searched · ${n(list, 'some')} with some gear, found by the piece · ${n(list, 'none')} with none, not looked at`);
  if (!what) families.forEach((f) => { const l = list.filter((g) => g.fam === f.id); console.log(`  ${f.id.padEnd(11)} ${String(n(l, 'searched')).padStart(3)} · ${String(n(l, 'some')).padStart(3)} · ${String(n(l, 'none')).padStart(3)}`); });
  const next = list.filter((g) => state(g.id) !== 'searched').sort((a, b) => (state(a.id) === 'some') - (state(b.id) === 'some') || links(b.id).length - links(a.id).length);
  console.log(`next, the best linked first:\n${next.slice(0, what ? 100 : 15).map((g) => `  ${g.id.padEnd(20)} ${g.name} (${links(g.id).length} links${state(g.id) === 'some' ? `, ${gearOf(g.id).length} on file` : ''})`).join('\n')}`);
}

// ── a survey's workspace ──────────────────────────────────────────────────
const REFUSES = /(^|\.)(equipboard|daily\.bandcamp|djmag|spin|udiscovermusic|faroutmagazine\.co|zzounds|reverb|xlr8r|allaboutjazz|kvraudio)\.(com|uk)$/; // sites that refuse automated visits: leave them alone
const known = () => json(path.join(here, 'gear-pages.json'));
const SIDES = [['artists', 'of the genre'], ['elsewhere', 'elsewhere']];

function start(id, dir) {
  const g = byId.get(id); if (!g) die(`no genre "${id}"`);
  if (!dir) die('start needs a folder');
  const f = path.join(dir, 'survey.json'); if (existsSync(f)) die(`${f} is already there`);
  mkdirSync(path.join(dir, 'pages'), { recursive: true });
  const index = rd('artist-index.json'), pages = known();
  const acts = [...new Set([...g.artists, ...Object.keys(index).filter((a) => index[a][0] === id), ...Object.keys(index).filter((a) => index[a].includes(id))])];
  // comparison groups already used, of genres near it in time, to pick from
  const near = Object.keys(survey).filter((k) => k !== id && survey[k].elsewhere.artists).map((k) => ({ k, d: Math.abs(byId.get(k).year - g.year) })).sort((a, b) => a.d - b.d).slice(0, 4);
  const mine = new Set(acts), other = near.length ? survey[near[0].k].elsewhere.artists.filter((a) => !mine.has(a)) : [];
  const withPages = (l) => Object.fromEntries(l.map((a) => [a, pages[a] || []]));
  save(f, { genre: id, what: near.length ? survey[near[0].k].elsewhere.what : '', how: '', artists: withPages(acts), elsewhere: withPages(other), leftOut: [], review: { leftOut: [], note: '' } });
  console.log(`${f}: ${acts.length} acts of ${g.name}, ${other.length} to compare with (the group used for ${near[0]?.k ?? 'nothing'}).`);
  if (near.length) console.log(`Other groups near ${g.year}: ${near.slice(1).map(({ k }) => `${k} (${byId.get(k).year}: ${survey[k].elsewhere.what})`).join(' · ')}`);
  console.log('Next: check both lists, add pages for the acts that have none, move acts of the genre out of the comparison, then `fetch`.');
}

const S = (dir) => { if (!dir || !existsSync(path.join(dir, 'survey.json'))) die('no survey.json in that folder: run `start` first'); return json(path.join(dir, 'survey.json')); };
const pageFile = (dir, u) => path.join(dir, 'pages', createHash('md5').update(u).digest('hex').slice(0, 12) + '.txt');
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…' };
const text = (h) => h.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|nav|footer)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<\/(p|li|h\d|div|tr|td|figcaption)>|<br ?\/?>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&#x([0-9a-f]+);/gi, (_, x) => String.fromCodePoint(parseInt(x, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
  .replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

async function fetchAll(dir) {
  const s = S(dir), hosts = new Map(), bad = [];
  for (const [k] of SIDES) for (const l of Object.values(s[k])) for (const u of l) { const h = new URL(u).host; if (!hosts.has(h)) hosts.set(h, new Set()); hosts.get(h).add(u); }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await Promise.all([...hosts].map(async ([h, list]) => { // sites side by side, one page at a time on each
    if (REFUSES.test(h)) { bad.push(`${h} refuses automated visits: ${list.size} page(s) skipped`); return; }
    for (const u of list) {
      if (existsSync(pageFile(dir, u))) continue;
      let why = '';
      for (let i = 0; i < 3; i++) {
        try {
          const r = await fetch(u, { signal: AbortSignal.timeout(25000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; source-check)' } });
          if (r.ok) { const h2 = await r.text(), title = text((h2.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1]).replace(/\s+/g, ' '); writeFileSync(pageFile(dir, u), `${title}\n${text(h2)}`); why = ''; break; }
          why = `HTTP ${r.status}`;
          if (r.status !== 429 && r.status < 500) break;
          await wait(20000);
        } catch (e) { why = e.cause?.code || e.name; await wait(3000); }
      }
      if (why) bad.push(`${why}  ${u}`);
      if (why === 'HTTP 403') { bad.push(`${h} refused: its other pages were left alone`); break; }
      await wait(1500);
    }
  }));
  bad.forEach((b) => console.log(b));
  thin(dir, s);
}
const load = (dir, l) => l.filter((u) => existsSync(pageFile(dir, u))).map((u) => { const t = readFileSync(pageFile(dir, u), 'utf8'), i = t.indexOf('\n'); return { u, title: t.slice(0, i), body: t.slice(i + 1) }; });
// The rate is only fair if both sides were read alike.
function thin(dir, s) {
  const per = SIDES.map(([k, name]) => { const c = Object.values(s[k]).map((l) => load(dir, l).length), read = c.filter(Boolean); console.log(`${read.length} of ${c.length} acts ${name} have a page, ${(read.reduce((a, b) => a + b, 0) / (read.length || 1)).toFixed(1)} each`); return read.reduce((a, b) => a + b, 0) / (read.length || 1); });
  if (per[1] && (per[0] / per[1] > 1.5 || per[1] / per[0] > 1.5)) console.log('⚠ one side is read more deeply than the other: that alone can make a piece look special');
}

// ── matching ──────────────────────────────────────────────────────────────
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (x) => [x.name, ...(x.aka || '').split(' · ')].map((w) => fold(w).trim()).filter((w) => w.length > 2)
  .map((w) => esc(w).replace(/[\s-]+/g, '[\\s-]*')).join('|'); // "TR-808" also finds "TR808" and "TR 808"
const finder = (re) => new RegExp(`(?<![a-z0-9])(?:${re})(?![a-z0-9])`, 'g');
const sidesOf = (dir, s) => SIDES.map(([k]) => Object.entries(s[k]).map(([a, l]) => ({ a, pages: load(dir, l).map((p) => ({ ...p, f: fold(p.body) })) })).filter((x) => x.pages.length));

function scan(dir) {
  const s = S(dir), [mine, other] = sidesOf(dir, s), pieces = new Map([...mine, ...other].map((x) => [x.a, 0]));
  if (!mine.length) die('no pages yet: run `fetch`');
  const rows = gear.map((x) => {
    const re = finder(words(x)), hit = (l) => l.filter((o) => o.pages.some((p) => { re.lastIndex = 0; return re.test(p.f); })).map((o) => { pieces.set(o.a, pieces.get(o.a) + 1); return o.a; });
    const k = hit(mine), m = hit(other); return { x, k, r: (k.length / mine.length) / ((m.length || 0.5) / (other.length || 1)), m };
  }).filter((r) => r.k.length >= 2).sort((a, b) => b.r - a.r);
  const filed = new Set(gearOf(s.genre).map((o) => o.x.id));
  console.log(`matches by script, none of them read: ${mine.length} acts of the genre, ${other.length} elsewhere`);
  rows.forEach(({ x, k, m, r }) => console.log(`${r >= 2 && k.length >= 3 ? '*' : ' '} ${x.id.padEnd(18)} ${String(k.length).padStart(3)} against ${String(m.length).padEnd(4)} ×${r.toFixed(1).padEnd(5)}${filed.has(x.id) ? ' (filed)' : ''} ${k.slice(0, 8).join(', ')}`));
  const few = [...pieces].filter(([, n]) => n < 2).map(([a]) => a);
  console.log(`\n${few.length} acts name fewer than two pieces and say little about gear; drop them on both sides alike: ${few.slice(0, 60).join(', ')}${few.length > 60 ? ' …' : ''}`);
  thin(dir, s);
}

function read(dir, id, more) {
  const s = S(dir), x = gear.find((g) => g.id === id);
  if (!x && !more) die(`no gear "${id}": give the words to look for as well`);
  const re = finder([x && words(x), more].filter(Boolean).join('|')), f = path.join(dir, `read-${id}.json`), old = existsSync(f) ? json(f) : null;
  const [mine, other] = sidesOf(dir, s), res = { gear: id };
  [mine, other].forEach((side, i) => {
    const key = SIDES[i][0]; res[key] = {};
    side.forEach(({ a, pages }) => {
      const seen = [];
      pages.forEach((p) => {
        let last = -999;
        for (const m of p.f.matchAll(re)) {
          if (m.index - last < 250) continue; last = m.index;
          // folding can shift a few characters, so the passage is cut with room to spare and is for reading
          const around = p.body.slice(Math.max(0, m.index - 220), m.index + m[0].length + 220).replace(/\n/g, ' ¶ ');
          const was = old?.[key]?.[a]?.find((o) => o.u === p.u && o.around === around);
          seen.push({ u: p.u, t: p.title, around, use: was ? was.use : null });
        }
      });
      if (seen.length) res[key][a] = seen;
    });
  });
  save(f, res);
  const st = tally(dir, s, res);
  console.log(`${f}: ${Object.keys(res.artists).length} acts of the genre and ${Object.keys(res.elsewhere).length} elsewhere match, ${st.unread} matches unread`);
  console.log('Judge each: set "use" to false, or, where the act really used it, to the passage copied word for word (25 to 300 characters; true is enough elsewhere). A false match is a sidebar, a shop menu, a wish, another player.');
  report(st);
}
function tally(dir, s, r) {
  const n = SIDES.map(([k]) => Object.values(s[k]).filter((l) => load(dir, l).length).length);
  const users = SIDES.map(([k]) => Object.entries(r[k]).filter(([, l]) => l.some((m) => m.use)).map(([a]) => a));
  return { n, users, unread: SIDES.flatMap(([k]) => Object.values(r[k])).flat().filter((m) => m.use === null).length };
}
function report({ n, users, unread }) {
  const [k, m] = users.map((u) => u.length), limit = Math.floor((k / (n[0] || 1)) * n[1] / 2 + 1e-9), ok = k >= 3 && m <= limit;
  console.log(`${unread ? 'so far' : 'read'}: ${k} of ${n[0]}, against ${m} of ${n[1]} elsewhere · ${ok ? `passes; fails at ${limit + 1} elsewhere${limit - m < 3 ? ' (close: search both sides again)' : ''}` : 'does not pass'}`);
  return ok;
}

function file(dir) {
  const s = S(dir), out = { gearUsed: [], gearSurvey: {}, gearReview: {} }, left = [...(s.review?.leftOut || [])], g = byId.get(s.genre);
  const seenOn = (l) => Object.keys(l).filter((a) => load(dir, l[a]).length), mine = seenOn(s.artists), other = seenOn(s.elsewhere);
  for (const f of readdirSync(dir).filter((n) => /^read-.*\.json$/.test(n))) {
    const r = json(path.join(dir, f)), st = tally(dir, s, r);
    console.log(`${r.gear}`);
    if (st.unread) die(`  ${st.unread} matches unread: judge them all first`);
    const ok = report(st), by = Object.entries(r.artists).filter(([, l]) => l.some((m) => m.use)).map(([a, l]) => { const m = l.find((o) => o.use); return { a, t: m.t, u: m.u, q: m.use }; });
    const odd = by.filter((b) => typeof b.q !== 'string' || b.q.length < 25 || b.q.length > 300);
    if (ok && odd.length) die(`  needs the passage, 25 to 300 characters, for ${odd.map((b) => b.a).join(', ')}`);
    if (ok) out.gearUsed.push({ gear: r.gear, id: s.genre, by, elsewhere: st.users[1].length });
    else if (st.users[0].length > 1) left.push({ gear: gear.find((x) => x.id === r.gear)?.name || r.gear, why: 'Counted: not at twice the rate elsewhere, or fewer than three acts.', count: `${st.users[0].length} of ${st.n[0]}, against ${st.users[1].length} of ${st.n[1]} elsewhere` });
  }
  if (out.gearUsed.length) {
    if (!s.what || !s.how) die('survey.json: say who the others are (what) and how they were counted (how)');
    out.gearSurvey[s.genre] = { artists: mine, elsewhere: { of: other.length, what: s.what, how: s.how, artists: other, ...(s.leftOut?.length ? { leftOut: s.leftOut } : {}) } };
  }
  out.gearReview[s.genre] = { on: new Date().toISOString().slice(0, 10), ...(left.length ? { leftOut: left } : {}), ...(s.review?.note ? { note: s.review.note } : {}) };
  save(path.join(dir, 'additions.json'), out);
  const lacks = out.gearUsed.filter((u) => !gear.some((x) => x.id === u.gear)).map((u) => u.gear);
  console.log(`\n${path.join(dir, 'additions.json')}: ${out.gearUsed.length} often-used entries for ${g.name}. Shorten the page titles (t), add what a page says shaped the sound ("gearKey")${lacks.length ? `, and a record under "gear" for ${lacks.join(', ')}` : ''}, then run merge-additions.mjs on it.`);
}

if (cmd === 'status') status(a1, a2);
else if (cmd === 'start') start(a1, a2);
else if (cmd === 'fetch') await fetchAll(a1);
else if (cmd === 'scan') scan(a1);
else if (cmd === 'read') read(a1, a2, a3);
else if (cmd === 'file') file(a1);
else die('usage: node scripts/gear.mjs status | start | fetch | scan | read | file   (see the header of this script)');
