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
//   node scripts/gear.mjs words [gear]            the words by which a piece is looked for on a page
//   node scripts/gear.mjs file <folder>           turns the judged matches into folder/additions.json for merge-additions.mjs
//
// The folder is a workspace outside the repository: pages are not ours to publish. Only `status` and `words` work without one, and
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
const edges = rd('edges.json'), gear = rd('gear.json'), survey = rd('gear-survey.json'), review = rd('gear-review.json').genres;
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
    const sig = (g) => g && JSON.stringify([g.name, g.fam, g.fam2, g.year, g.def, g.why, g.traits, g.artists]);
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
  for (const [k] of SIDES) for (const l of Object.values(s[k])) for (const u of l) { const h = new URL(u).host.replace(/^www\./, ''); if (!hosts.has(h)) hosts.set(h, new Set()); hosts.get(h).add(u); }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await Promise.all([...hosts].map(async ([h, list]) => { // sites side by side, one page at a time on each
    if (REFUSES.test(h)) { bad.push(`${h} refuses automated visits: ${list.size} page(s) skipped`); return; }
    for (const u of list) {
      if (existsSync(pageFile(dir, u))) continue;
      let why = '';
      for (let i = 0; i < 3; i++) {
        try {
          const r = await fetch(u, { signal: AbortSignal.timeout(25000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; source-check)' } });
          if (r.ok && REFUSES.test(new URL(r.url).host)) { why = 'leads to a site that refuses automated visits:'; break; }
          if (r.ok) { const h2 = await r.text(), title = text((h2.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1]).replace(/\s+/g, ' '), body = text(h2); if (body.length < 400 || /just a moment|are you (a )?human|attention required|access denied/i.test(title)) { why = 'no article on it, perhaps a robot check:'; break; } writeFileSync(pageFile(dir, u), `${title}\n${body}`); why = ''; break; }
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
// How a page names a piece: its name and aliases, and each of them without the maker ("Stratocaster") or the kind of
// thing it is ("Farfisa"). Hyphens, spaces and a plural are optional: "TR-808" finds "TR808", "TR 808s". `words <gear>`
// shows what is looked for. What this cannot know goes in MORE (a regex); a word that says nothing alone goes in BROAD.
const MAKERS = /^(roland|yamaha|korg|akai|e-mu|fender|gibson|gretsch|epiphone|marshall|vox|laney|peavey|ampeg|ibanez|boss|electro-harmonix|eventide|ams|emt|alesis|tascam|shure|sony|oberheim( and dave smith)?|moog|arp|ems|casio|linn|simmons|ensoniq|hohner|steinberg|dave smith|sequential( circuits)?|clavia|native instruments|proco|focusrite|lennardigital|refx|u-he|line 6|emg|access|mesa\/boogie|rca|technics|lexicon|propellerhead|strymon) (?=\S)/;
const KIND = / (electric guitar|acoustic guitar|guitars?|organ|electric piano|piano|pedals?|speaker|amp|amplifiers|stack|microphone|synthesizer|drums|percussion|active pickups|sequencer|drum computer|plug-ins|live|series|machine|deck)$/;
const BROAD = new Set('acoustic,active,alternate,analog delay,apple,bass,bass amp,bass amplifier,brass,catalog,chopped,classical,combo,compressor,computer,contact,daw,delay modeler,digital,distortion,drop d and lower tunings,dsi,electric,electronic,envelope,faders,flamenco,fm synthesis,found objects,fuzz-tone,generator,hawaiian,hollow-body,horn,hybrid,kay, harmony and silvertone,loop,lower tunings,mandolins,max,metal,mixer,moog,national,octave,organ,overdriven valve,percussion,plug-in,pumping,ribbon,sequencer,sequential,six-string,slide,soft synth,spanish,steel,studio,tape,tape loops,triggers,tube,usb,vst,330,360,505,700,studios,chorus,sub,compact,wah,small,modular,baritone,offset,vi,popping,slapping,stack,amp,amplifiers,mark,overdrive,rotary,heavy metal,echo,250,44,77,520,81,tube vocal,circuits,string,drums,midi,rhythm,preset drum,triggered,v-shaped,instruments,saturation,oberheim,harmony,sears,beatle,virtual analogue,martin,guild,screwed,sampling,seven-,modular synthesizer,eps,twin,bass line,acoustic recording,electric,valve,folk,di,hats,jingles,scraper,indian hand,clave'.split(','));
// everyday words that are also a piece's name: only counted with a capital
const CASED = /^(reason|massive|nexus|diva|voyager|virus|continental|odyssey|mustang|jaguar|boogie|supergroup|rat|kramer|esquire|emulator|tele|marshall|mesa|guild|linn|triton|precision|taurus|decapitator|hummingbird|strat|twin|casino|riviera|sheraton|princeton|movement|scarlett|solina|lexicon|bozak|clav|rhodes)s?$/;
const MORE = {
  tremolo: '(?<!(?:bigsby|floating)[\\s-]*)tremolos?(?![\\s-]*(?:arm|bar|system|unit|pick|strum|spring|tailpiece|bridge|block))', layeredvocals: 'double[\\s-]*track(?:ed|ing)? (?:vocals?|voices?)|(?:layered|stacked|multi[\\s-]*tracked) (?:vocals?|voices?|harmonies)', fieldrecordings: 'location recordings?',
  tapping: 'finger[\\s-]*tapp(?:ing|ed)|tapped (?:guitars?|riffs?|notes?|harmonics?)', sunnmodelt: 'sunn (?:amps?|heads?|stacks?)', glissando: 'gliss',
  vinylcrackle: 'vinyl (?:crackle|hiss|dust)', vocalchops: 'vocal[\\s-]*chop(?:ping)?|chopped(?:[\\s-]*up)? vocals?',
  fairlight: 'fairlight', solina: 'solina', slapback: 'slapback', sidechain: 'side[\\s-]*chain(?:ed|ing)?', dr55: 'dr[\\s-]*55|dr\\.? rhythm', phaser: 'phas(?:ing|ed)', autotune: 'auto[\\s-]*tun(?:ed|ing)',
  twinreverb: '(?:an?|the|my|his|her|our|their|old|two|fender|blackface|silverface) twins?',
  minimoog: 'mini[\\s-]*moog|model[\\s-]*d', prophet5: 'prophet[\\s-]*(?:five|v|t8)?', mpc: 'mpc[\\s-]*\\d+\\w*', spaceecho: 're[\\s-]*(?:150|501|555)|roland (?:301|501|555)|555|301 echo unit', marshall: 'jtm[\\s-]*45|plexi|valvestate|silver jubilee',
  mesaboogie: 'mesa|rectifier', hammond: 'c[\\s-]*3|[bc][\\s-]*3 organ', pbass: 'precision', jazzchorus: 'jc[\\s-]*(?:55|77|120)|jazz chorus', farfisa: 'farfisia', vcs3: 'synthi', clavinet: 'clav', jp8000: 'jp[\\s-]*8080', juno: 'juno', ableton: 'ableton', nordlead: 'nord (?:lead|rack|modular|wave|stage|electro)',
  martinacoustic: 'martin (?:acoustic|guitars?|flat|dreadnought|0+-?\\d+|d-?\\d+)', guildacoustic: 'guild (?:acoustic|[dfm]-?\\d+)', wah: 'wah', fuzz: 'fuzz', twelvestring: '(?:twelve|12)[\\s-]*strings?', rickenbacker: 'rickenbacker|rickenbackers', moogmodular: 'modular moog|moog modular|moog (?:55|35|iii|3)', turntable: 'sl[\\s-]*1200|1210s?', tubeamp: 'valve amps?|tube amps?',
  emulator: 'emulator (?:i|ii|iii|2|3)', akais: 's[\\s-]*(?:612|700|900|950|1000|1100|2000|3000)(?:xl|s|i|hd)?', simmons: 'simmons|sds[\\s-]*\\w+', lm1: 'linn(?:[\\s-]*drum)?', delay: 'delays?', tape: 'tape (?:loops?|machine|recorder|deck)|reel[\\s-]to[\\s-]reel|revox', slide: 'slide guitar|bottleneck', extendedrange: '(?:seven|eight|7|8)[\\s-]*strings?', resonator: 'dobro|national (?:steel|guitar|resonator)|resonator', hollowbody: 'es[\\s-]*(?:125|175|225|295)|hollow[\\s-]*body', mellotron: 'mellotron|chamberlin', chorus: 'chorus pedal|ce[\\s-]*2|small clone', catalogueguitar: 'silvertone|harmony (?:guitar|stratotone|rocket|sovereign|bobkat)|kay (?:guitar|bass)', usbmic: 'usb mic(?:rophone)?', platereverb: 'emt[\\s-]*140|plate reverb', ds1: 'ds[\\s-]*[12]', u47: 'u[\\s-]*4[78]', directinjection: '(?:straight|direct(?:ly)?) (?:in)?to the (?:desk|board|console|mixer)|di[\\s-]?(?:box(?:es)?|unit)|di[-\']e?d', cs60: 'cs[\\s-]*[56]0',
};
// aliases that are for the atlas's own search: on a page they are any delay, any interface
const NOT_FOR = { tremolo: ['tremolo'], layeredvocals: ['double tracked', 'double-tracked', 'double tracking'], tapping: ['tapping'], sunnmodelt: ['sunn'], arp2500: ['2500'], dl4: ['delay', 'looper'], dmx1580: ['digital delay'], scarlett: ['audio interface'], steelstring: ['acoustic guitar', 'folk guitar'], fingerdrumming: ['pad controller', 'akai mpd', 'mpd', 'akai mpk', 'mpk'], bassman: ['4x10'], u47: ['large-diaphragm condenser', 'valve microphone'], hihat: ['open hat'], jaguar: ['offset guitar'], jazzmaster: ['offset guitar'], voxcontinental: ['combo organ'], farfisa: ['combo organ'] };
const flat = (s) => s.replace(/[^\x00-\x7f]/g, (c) => { const f = fold(c); return f.length === 1 ? f : c; }).toLowerCase(); // like fold, but every character keeps its place
const names = (x) => {
  const out = new Set(), put = (w) => { w = w.trim(); if (w.length > 1 && !BROAD.has(w) && !NOT_FOR[x.id]?.includes(w)) out.add(w); };
  [x.name, ...(x.aka || '').split(' · ')].filter(Boolean).map((w) => fold(w).trim()).forEach((w) => {
    const maker = (w.match(MAKERS) || [''])[0];
    [w, ...w.split(/,? and |, /).map((p, i) => (i && maker && !MAKERS.test(p) ? maker + p : p))].forEach((p) => { [p, p.replace(MAKERS, ''), p.replace(KIND, ''), p.replace(MAKERS, '').replace(KIND, '')].forEach(put); });
  });
  return [...out];
};
const pattern = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]*').replace(/(?<=[a-z])(?=\d)/g, '[\\s-]*') + (/[a-z].*\d$/.test(w) ? '(?:[a-z]{1,3}\\d?)?' : '') + "(?:'?s)?"; // and "SL-1200MK2", "DX7IID"
const words = (x) => [...names(x).map(pattern), MORE[x.id]].filter(Boolean).join('|');
const finder = (re) => { try { return new RegExp(`(?<![a-z0-9])(?:${re})(?![a-z0-9])`, 'gi'); } catch (e) { return die(`not a regex: ${e.message}`); } };
/** Where a piece is named on a page. `more`: words the caller gave, which are taken as they are. */
const spots = (re, p) => [...p.f.matchAll(re)].filter((m) => !CASED.test(m[0]) || /[A-Z0-9]/.test(p.body[m.index]));
const sidesOf = (dir, s) => SIDES.map(([k]) => Object.entries(s[k]).map(([a, l]) => ({ a, pages: load(dir, l).map((p) => ({ ...p, f: flat(p.body) })) })).filter((x) => x.pages.length));

function scan(dir) {
  const s = S(dir), [mine, other] = sidesOf(dir, s), pieces = new Map([...mine, ...other].map((x) => [x.a, 0]));
  if (!mine.length) die('no pages yet: run `fetch`');
  const rows = gear.map((x) => {
    const re = finder(words(x)), hit = (l) => l.filter((o) => o.pages.some((p) => spots(re, p).length)).map((o) => { pieces.set(o.a, pieces.get(o.a) + 1); return o.a; });
    const k = hit(mine), m = hit(other); return { x, k, r: (k.length / mine.length) / ((m.length || 0.5) / (other.length || 1)), m };
  }).filter((r) => r.k.length >= 2).sort((a, b) => b.r - a.r);
  const filed = new Set(gearOf(s.genre).map((o) => o.x.id));
  console.log(`matches by script, none of them read: ${mine.length} acts of the genre, ${other.length} elsewhere`);
  rows.forEach(({ x, k, m, r }) => console.log(`${r >= 2 && k.length >= 3 ? '*' : ' '} ${x.id.padEnd(18)} ${String(k.length).padStart(3)} against ${String(m.length).padEnd(4)} ×${r.toFixed(1).padEnd(5)}${filed.has(x.id) ? ' (filed)' : ''} ${k.slice(0, 8).join(', ')}`));
  const few = [...pieces].filter(([, n]) => n < 2).map(([a]) => a);
  console.log(`\n${few.length} acts name fewer than two pieces and say little about gear; drop them on both sides alike: ${few.slice(0, 60).join(', ')}${few.length > 60 ? ' …' : ''}`);
  thin(dir, s);
}

/** Every place a piece is named on the pages of the acts now in the survey, with the judgements already made. A judgement
 *  is dropped only where the page now names the piece somewhere it had not been read. */
function match(dir, s, id, more, old) {
  const x = gear.find((g) => g.id === id);
  if (!x && !more) die(`no gear "${id}": give the words to look for as well`);
  const re = finder([x && words(x), more].filter(Boolean).join('|')), res = { gear: id, ...(more ? { more } : {}) };
  sidesOf(dir, s).forEach((side, i) => {
    const key = SIDES[i][0]; res[key] = {};
    side.forEach(({ a, pages }) => {
      const seen = [];
      pages.forEach((p) => {
        const groups = [];
        spots(re, p).forEach((m) => { const g = groups.at(-1); if (g && m.index - g[0].index < 250) g.push(m); else groups.push([m]); });
        // an act may have moved from one side of the survey to the other since it was read
        const was = SIDES.flatMap(([k]) => old?.[k]?.[a] || []).filter((o) => o.u === p.u), refused = new Set(was.filter((o) => o.use === false).flatMap((o) => o.at));
        groups.forEach((g) => {
          const at = g.map((m) => m.index), end = g.at(-1), yes = was.find((o) => o.use && o.at.some((n) => at.includes(n)));
          seen.push({ u: p.u, t: p.title, at, around: p.body.slice(Math.max(0, at[0] - 220), end.index + end[0].length + 220).replace(/\n/g, ' ¶ '), use: yes ? yes.use : at.every((n) => refused.has(n)) ? false : null });
        });
      });
      if (seen.length) res[key][a] = seen;
    });
  });
  return res;
}
function read(dir, id, more) {
  const s = S(dir), f = path.join(dir, `read-${id}.json`), old = existsSync(f) ? json(f) : null, res = match(dir, s, id, more || old?.more, old);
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
  const [k, m] = users.map((u) => u.length), limit = Math.floor((k / (n[0] || 1)) * n[1] / 2 + 1e-9), ok = k >= 3 && n[1] > 0 && m <= limit;
  console.log(`${unread ? 'so far' : 'read'}: ${k} of ${n[0]}, against ${m} of ${n[1]} elsewhere · ${ok ? `passes; fails at ${limit + 1} elsewhere${limit - m < 3 ? ' (close: search both sides again)' : ''}` : 'does not pass'}`);
  return ok;
}

function file(dir) {
  const s = S(dir), out = { gearUsed: [], gearSurvey: {}, gearReview: {} }, left = [...(s.review?.leftOut || [])], g = byId.get(s.genre);
  const key = new Set(gear.filter((x) => x.genres.some((l) => l.id === s.genre)).map((x) => x.id)), plain = (t) => fold(t).replace(/\s+/g, ' ');
  const seenOn = (l) => Object.keys(l).filter((a) => load(dir, l[a]).length), mine = seenOn(s.artists), other = seenOn(s.elsewhere);
  if (!other.length) die('nobody to compare with: no act under `elsewhere` has a page');
  if (other.length < 30) console.log(`⚠ only ${other.length} acts to compare with; 30 or more make a fair count`);
  for (const f of readdirSync(dir).filter((n) => /^read-.*\.json$/.test(n))) {
    // matched afresh: the survey or its pages may have changed since the matches were judged
    const was = json(path.join(dir, f)), r = match(dir, s, was.gear, was.more, was), st = tally(dir, s, r);
    console.log(`${r.gear}`);
    if (st.unread) { save(path.join(dir, f), r); die(`  ${st.unread} matches unread: judge them all first (${f})`); }
    if (key.has(r.gear)) { console.log('  already Key Gear there, which says more: nothing to file'); continue; }
    const ok = report(st), by = Object.entries(r.artists).filter(([, l]) => l.some((m) => m.use)).map(([a, l]) => { const m = l.find((o) => o.use); return { a, t: m.t, u: m.u, q: m.use }; });
    const odd = by.filter((b) => typeof b.q !== 'string' || b.q.length < 25 || b.q.length > 300);
    if (ok && odd.length) die(`  needs the passage, 25 to 300 characters, for ${odd.map((b) => b.a).join(', ')}`);
    if (ok) for (const b of by) {
      const p = load(dir, [b.u])[0], x = gear.find((g) => g.id === r.gear);
      if (!plain(p.body).includes(plain(b.q))) die(`  the passage for ${b.a} is not on ${b.u} word for word: "${b.q}"`);
      if (!spots(finder([x && words(x), r.more].filter(Boolean).join('|')), { f: flat(b.q), body: b.q }).length) console.log(`  ⚠ the passage for ${b.a} does not name the piece: "${b.q}"`);
    }
    if (ok) out.gearUsed.push({ gear: r.gear, id: s.genre, by, elsewhere: st.users[1].length });
    else if (st.users[0].length > 1) left.push({ gear: gear.find((x) => x.id === r.gear)?.name || r.gear, why: 'Counted: not at twice the rate elsewhere, or fewer than three acts.', count: `${st.users[0].length} of ${st.n[0]}, against ${st.users[1].length} of ${st.n[1]} elsewhere` });
  }
  if (out.gearUsed.length) {
    if (!s.what || !s.how) die('survey.json: say who the others are (what) and how they were counted (how)');
    out.gearSurvey[s.genre] = { artists: mine, elsewhere: { of: other.length, what: s.what, how: s.how, artists: other, ...(s.leftOut?.length ? { leftOut: s.leftOut } : {}) } };
  }
  // the validator's rule: a note in brackets and a second name after " / " are allowed
  const index = rd('artist-index.json'), fresh = out.gearUsed.length ? mine.filter((a) => !index[a]).flatMap((a) => a.replace(/\s*\([^)]*\)/g, '').split(' / ')).filter((a) => !index[a]) : [];
  if (fresh.length) { out.artistIndex = Object.fromEntries(fresh.map((a) => [a, [s.genre]])); console.log(`\nnot in the artist index yet, added under ${g.name} (put a better fitting genre first where there is one): ${fresh.join(', ')}`); }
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
else if (cmd === 'words') gear.filter((x) => !a1 || x.id === a1).forEach((x) => console.log(`${x.id}: ${names(x).join(' · ')}${MORE[x.id] ? ` · /${MORE[x.id]}/` : ''}`));
else die('usage: node scripts/gear.mjs status | words | start | fetch | scan | read | file   (see the header of this script)');
