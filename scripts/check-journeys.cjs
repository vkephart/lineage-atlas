// Walks every step of every journey and checks that the genre the step has reached, its disc and its name, is
// in view: not under the journey card, the zoom buttons or the header, and not off the side of the screen.
//
//   node scripts/check-journeys.cjs [phone|wide|all]        (ATLAS_URL, default http://localhost:5173/)
//
// phone: 390x844, and the owner's phone as Chromium can imitate it (402x812 with a 62pt top inset, 402x874 with
// 62pt and 34pt). wide: 1440x900 and an iPad both ways up. Exits 1 if any step fails. A layout takes about three
// minutes: each step is measured after its move has finished.
const { chromium } = require('playwright');

const URL = process.env.ATLAS_URL || 'http://localhost:5173/';
const PHONE = [
  { name: '390x844', w: 390, h: 844 },
  { name: '402x812 inset 62/0', w: 402, h: 812, top: 62, bottom: 0 },
  { name: '402x874 inset 62/34', w: 402, h: 874, top: 62, bottom: 34 },
];
const WIDE = [
  { name: '1440x900', w: 1440, h: 900, wide: true },
  { name: '1180x820', w: 1180, h: 820, wide: true },
  { name: '820x1180', w: 820, h: 1180, wide: true },
];
const which = process.argv[2] || 'phone';
const LAYOUTS = which === 'all' ? PHONE.concat(WIDE) : which === 'wide' ? WIDE : PHONE;
const hit = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function walk(browser, L) {
  const ctx = await browser.newContext({ viewport: { width: L.w, height: L.h }, deviceScaleFactor: 1, hasTouch: !L.wide, isMobile: !L.wide });
  const page = await ctx.newPage();
  if (L.top || L.bottom) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: L.top, bottom: L.bottom, left: 0, right: 0 } });
  }
  await page.goto(URL);
  await page.waitForSelector('[data-node]');
  await page.waitForTimeout(900);
  const paths = page.locator('[aria-label="Guided paths"]'), pick = page.locator('.gx-paths button.hv-bg07');
  await paths.click();
  await pick.first().waitFor();
  const count = await pick.count();
  await paths.click();
  const rows = [];
  for (let j = 0; j < count; j++) {
    await paths.click();
    await pick.nth(j).click();
    for (;;) {
      await page.waitForTimeout(950); // the move takes 0.7s
      const m = await page.evaluate(() => {
        const R = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
        const cur = document.querySelector('[data-node].gx-sel'), card = document.querySelector('.gx-journey');
        const name = cur && cur.querySelector('.gx-nl > div'), btns = card.querySelectorAll('button');
        return {
          head: card.firstElementChild.firstElementChild.textContent, genre: name && name.textContent,
          disc: R(cur && cur.querySelector('.gx-disc')), name: R(name), card: R(card), ctrl: R(document.querySelector('.gx-ctrl')),
          header: document.querySelector('.gx-ruler').getBoundingClientRect().bottom, last: /Finish/.test(btns[btns.length - 1].textContent),
        };
      });
      const problems = [];
      for (const [what, r] of [['disc', m.disc], ['name', m.name]]) {
        if (!r) { problems.push(what + ' not found'); continue; }
        if (hit(r, m.card)) problems.push(what + ' under the card');
        if (hit(r, m.ctrl)) problems.push(what + ' under the zoom buttons');
        if (r.top < m.header) problems.push(what + ' under the header');
        if (r.left < 0 || r.right > L.w) problems.push(what + ' off the side (' + Math.round(r.left) + ' to ' + Math.round(r.right) + ' of ' + L.w + ')');
      }
      rows.push({ layout: L.name, step: m.head, genre: m.genre, card: Math.round(m.card.bottom - m.card.top), problems });
      if (m.last) break;
      await page.locator('.gx-journey button', { hasText: 'Next' }).click();
    }
    await page.locator('.gx-journey button', { hasText: 'Exit' }).click();
    await page.waitForTimeout(500);
  }
  await ctx.close();
  return rows;
}

(async () => {
  const browser = await chromium.launch();
  const rows = (await Promise.all(LAYOUTS.map((L) => walk(browser, L)))).flat();
  await browser.close();
  const bad = rows.filter((r) => r.problems.length);
  for (const b of bad) console.log(b.layout + ' | ' + b.step + ' | ' + b.genre + ' | card ' + b.card + 'px | ' + b.problems.join('; '));
  console.log(rows.length + ' steps measured on ' + LAYOUTS.length + ' layouts, ' + bad.length + ' with the current genre hidden');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
