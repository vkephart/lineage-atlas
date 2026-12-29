/* Checks the addresses of genres and gear (#/genre/shoegaze, #/gear/jazzmaster) at phone and desktop width: they open
 * their page, follow what is open, add nothing to the history, survive a reload, and a retired id leads to its heir.
 *   ATLAS_URL=http://localhost:5173/ node scripts/check-addresses.cjs
 * Exits 1 if anything fails. Needs Playwright, like check-layout.cjs. */
const { chromium } = require('playwright');
const { retired } = require('../data/ids.json');
const U = process.env.ATLAS_URL || 'http://localhost:5173/';
let bad = 0;

async function check(browser, w, h) {
  const p = await browser.newPage({ viewport: { width: w, height: h } }), errors = [], out = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const ok = (name, cond, seen) => { if (!cond) bad++; out.push((cond ? 'ok    ' : 'FAIL  ') + name + (cond ? '' : ' ' + JSON.stringify(seen))); };
  const state = () => p.evaluate(() => {
    const a = window.__atlas, s = a.state, n = s.selectedNodeId && document.querySelector('[data-node] [data-name="' + s.selectedNodeId + '"]');
    const d = n && n.closest('[data-node]').querySelector('.gx-disc').getBoundingClientRect(), panel = document.querySelector('.gx-panel'), sheet = panel ? panel.getBoundingClientRect().top : innerHeight;
    return { genre: s.selectedNodeId, gear: s.gearId, hash: location.hash, title: document.title, history: history.length, view: a.view,
      // the room the map has: below the ruler, above the sheet or left of the panel
      at: d && [Math.round(d.x + d.width / 2), Math.round(d.y + d.height / 2)], room: [0, 100, a.state.isMobile ? innerWidth : innerWidth - 408, a.state.isMobile ? sheet : innerHeight],
      drawn: new DOMMatrix(getComputedStyle(document.querySelector('[data-node]').parentElement).transform).a };
  });
  const open = async (hash) => { await p.goto('about:blank'); await p.goto(U + hash); await p.waitForSelector('[data-node]'); await p.waitForTimeout(1100); return state(); };
  const does = async (fn, arg) => { await p.evaluate(fn, arg); await p.waitForTimeout(1000); return state(); };

  let s = await open('');
  ok('without an address the map opens', !s.genre && !s.gear && !s.hash, s);
  const before = s.history, gear = await does(() => window.__atlas.selectGear('jazzmaster'));
  ok('opening gear writes its address, not the history', gear.hash === '#/gear/jazzmaster' && gear.history === before, gear);
  s = await does(() => window.__atlas.selectNode('shoegaze', false));
  ok('then a genre writes its own', s.hash === '#/genre/shoegaze' && s.title.startsWith('Shoegaze') && s.history === before, s);
  s = await does(() => window.__atlas.closePanel());
  ok('closing clears it', !s.hash && s.title.startsWith('The Music'), s);
  s = await open('#/genre/shoegaze');
  ok('an address opens its genre, its disc clear of ruler and panel', s.genre === 'shoegaze' && s.at && s.at[0] > s.room[0] && s.at[0] < s.room[2] && s.at[1] > s.room[1] && s.at[1] < s.room[3], s);
  ok('and the map is drawn there', Math.abs(s.drawn - s.view.k) < 0.01, s);
  s = await open('#/gear/jazzmaster');
  ok('and gear, framed as when it is chosen', s.gear === 'jazzmaster' && Math.abs(s.view.k - gear.view.k) < 0.02 && Math.abs(s.view.x - gear.view.x) < 12 && Math.abs(s.view.y - gear.view.y) < 12, [s, gear.view]);
  s = await does(() => { location.hash = '#/genre/dub'; });
  ok('changing the address follows', s.genre === 'dub' && !s.gear, s);
  s = await does(() => { location.hash = '#/genre/nosuch'; });
  ok('an unknown one leaves what is open', s.genre === 'dub' && s.hash === '#/genre/dub', s);
  await p.reload(); await p.waitForTimeout(1200); s = await state();
  ok('a reload keeps it', s.genre === 'dub', s);
  await p.goto('about:blank'); await p.goto(U + '#/genre/shoegaze'); await p.waitForFunction(() => window.__atlas);
  s = await does(() => window.__atlas.startJourney(window.__atlas.JOURNEYS[0].id));
  ok('a journey started while loading is left alone', !s.genre && !s.hash, s);
  s = await open('#/genre/nosuch');
  ok('an unknown one opens the map', !s.genre && !s.hash, s);
  for (const [kind, one] of [['genres', 'genre'], ['gear', 'gear']]) for (const [id, heir] of Object.entries(retired[kind])) {
    s = await open(`#/${one}/${id}`);
    ok(`retired ${one} ${id} opens ${heir || 'the map'}`, (s[one] || null) === heir, s);
  }
  ok('no errors on the page', !errors.length, errors);
  await p.close();
  return [`${w}x${h}`, ...out].join('\n');
}

(async () => {
  const b = await chromium.launch();
  console.log((await Promise.all([[390, 844], [1440, 900]].map(([w, h]) => check(b, w, h)))).join('\n'));
  await b.close();
  console.log(bad ? `${bad} failed` : 'all ok');
  process.exit(bad ? 1 : 0);
})();
