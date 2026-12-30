// Opens every piece of gear and checks the names of its genres on the map: no two may overlap. All of a piece's genres are lit whatever the zoom, so computeLod's
// guarantee does not cover them; gearNames in src/Atlas.tsx moves them apart. Run it after adding gear or genres to gear, or
// after a change to the layout or the names. The layouts run side by side: two to three minutes for all four.
//   npm run dev, then: node scripts/check-gear-names.cjs [phone|wide|all] [gear id …]      (ATLAS_URL to use another server)
// Exits 1 on an overlap. A name that touches another lit genre's disc, stands nearer to it than to its own or is cut off by the side of the screen is listed, not
// failed: some discs stand too close together for it, and the widest-reaching gear cannot all be framed on a small screen.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const URL = process.env.ATLAS_URL || 'http://localhost:5173/';
const args = process.argv.slice(2);
const which = ['phone', 'wide', 'all'].includes(args[0]) ? args.shift() : 'phone';
const gear = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/gear.json'), 'utf8')).filter((g) => !args.length || args.includes(g.id));
const LAYOUTS = {
  phone: [{ name: '390x844', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    { name: '402x874 inset 62/34', viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, inset: { top: 62, bottom: 34, left: 0, right: 0 } }], // the owner's phone
  wide: [{ name: '1440x900', viewport: { width: 1440, height: 900 } }, { name: '820x1180', viewport: { width: 820, height: 1180 }, hasTouch: true }],
};
const layouts = which === 'all' ? [...LAYOUTS.phone, ...LAYOUTS.wide] : LAYOUTS[which];

const measure = () => {
  // the drawn lines of a name, not its box: a name set on two lines leaves room beside the shorter one
  const lit = [...document.querySelectorAll('.gx-lit')].map((n) => {
    const nl = n.querySelector('.gx-nl'), lines = [];
    for (const el of nl.children) {
      if (getComputedStyle(el).visibility === 'hidden') continue;
      const r = document.createRange(); r.selectNodeContents(el); lines.push(...[...r.getClientRects()].map((b) => [b.left, b.top, b.right, b.bottom]));
    }
    const d = n.querySelector('.gx-disc').getBoundingClientRect();
    return { name: nl.children[0].innerText, lines, disc: [d.left, d.top, d.right, d.bottom] };
  });
  const over = (a, b) => Math.min(Math.min(a[2], b[2]) - Math.max(a[0], b[0]), Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const gap = (a, d) => Math.hypot(Math.max(0, d[0] - a[2], a[0] - d[2]), Math.max(0, d[1] - a[3], a[1] - d[3]));
  const near = (a, d) => Math.min(...a.lines.map((p) => gap(p, d)));
  const names = [], discs = [], cut = [], stray = [];
  lit.forEach((a, i) => {
    lit.forEach((b, j) => {
      if (j > i && a.lines.some((p) => b.lines.some((q) => over(p, q) > 1.5))) names.push(a.name + ' / ' + b.name);
      if (j !== i && a.lines.some((p) => over(p, b.disc) > 3)) discs.push(a.name + ' on ' + b.name);
    });
    const own = near(a, a.disc), other = lit.filter((b) => b !== a && near(a, b.disc) < own - 1).sort((b, c) => near(a, b.disc) - near(a, c.disc))[0];
    if (other) stray.push(a.name + ' by ' + other.name + ' (' + near(a, other.disc).toFixed(0) + 'px, its own ' + own.toFixed(0) + 'px)');
    if (a.lines.some((p) => p[0] < 0 || p[2] > innerWidth)) cut.push(a.name);
  });
  return { n: lit.length, names, discs, cut, stray };
};

(async () => {
  const browser = await chromium.launch();
  let bad = 0;
  await Promise.all(layouts.map(async ({ name, inset, ...opts }) => {
    const res = {}; let next = 0;
    await Promise.all(Array.from({ length: Math.max(1, Math.floor(8 / layouts.length)) }, async () => { // eight pages in all
      const ctx = await browser.newContext(opts), page = await ctx.newPage();
      if (inset) await (await ctx.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
      await page.goto(URL); await page.waitForSelector('[data-node]');
      await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;box-shadow:none!important}canvas{display:none!important}' }); // only the names' places matter here
      while (next < gear.length) {
        const g = gear[next++], input = page.locator('input').first();
        await input.fill(g.name);
        await page.locator(`.gx-srch-dd [data-gear="${g.id}"]`).click({ timeout: 20000 }); // in the search list: the open page may name it too
        await page.waitForTimeout(150);
        await page.evaluate(async () => { // the map is put in its new frame after the sheet has been laid out: wait until it stands still
          const at = () => { const b = document.querySelector('.gx-lit .gx-disc').getBoundingClientRect(); return b.left + ',' + b.top + ',' + b.width; };
          for (let last = '', same = 0, n = 0; same < 4 && n < 100; n++) { const now = at(); same = now === last ? same + 1 : 0; last = now; await new Promise((r) => setTimeout(r, 60)); }
        });
        res[g.id] = await page.evaluate(measure);
        const want = g.genres.length + (g.used || []).length;
        if (res[g.id].n !== want) { res[g.id].names.push(`${res[g.id].n} genres lit, not ${want}`); }
      }
      await ctx.close();
    }));
    const f = (k) => gear.filter((g) => res[g.id][k].length).map((g) => `  ${g.id}: ${res[g.id][k].join('; ')}`);
    const o = f('names'), d = f('discs'), c = f('cut'), y = f('stray'); bad += o.length;
    console.log(`${name}: ${gear.length} pieces · ${o.length} with overlapping names · ${d.length} with a name on another lit disc · ${y.length} with a name nearer to another lit disc than to its own · ${c.length} with a name cut off by the screen's side`);
    [['overlap', o], ['on a disc', d], ['nearer to another', y], ['cut off', c]].forEach(([t, l]) => { if (l.length) console.log(` ${t}:\n${l.join('\n')}`); });
  }));
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
