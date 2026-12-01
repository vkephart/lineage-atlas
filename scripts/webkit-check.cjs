#!/usr/bin/env node
/* Run the atlas in WebKit (the engine family of iPhone Safari) at phone width and exercise zooming.
 *
 *   node scripts/webkit-check.cjs [url] [outDir]        # default http://127.0.0.1:5173/ and the current directory
 *
 * Needs WebKitGTK's driver and a virtual display:  apt-get install -y webkit2gtk-driver xvfb
 * (Playwright's own WebKit build is not used: its download host is not reachable from the cloud environment.)
 *
 * What it does: loads the page in MiniBrowser at 2x pixel density and phone width, taps the zoom buttons, pinches
 * in and out through the app's own pointer handlers, selects a genre, and reports
 *   - uncaught errors,
 *   - whether the web process survived (its pid is unchanged),
 *   - the web process's peak memory, the number worth comparing between two builds,
 *   - that the zoom tier matches the zoom afterwards,
 * and writes webkit-landing.png, webkit-zoomed.png and webkit-selected.png to outDir.
 *
 * It is software-rendered, so frame timings mean little and it is far slower than a phone; compare builds against
 * each other (run it against `main` from a second worktree) rather than reading absolute numbers. It has no notch
 * and no iOS memory limit: it narrows the gap to a real iPhone, it does not close it.
 */
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const URL_ = process.argv[2] || 'http://127.0.0.1:5173/';
const OUT = process.argv[3] || '.';
const PORT = 4460 + Math.floor(Math.random() * 30);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const disp = ':' + (80 + (PORT % 10));
  const xv = spawn('Xvfb', [disp, '-screen', '0', '1600x2600x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
  await sleep(700);
  const env = { ...process.env, DISPLAY: disp, GDK_SCALE: '2', GDK_BACKEND: 'x11', LIBGL_ALWAYS_SOFTWARE: '1', WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1', NO_AT_BRIDGE: '1', no_proxy: 'localhost,127.0.0.1', NO_PROXY: 'localhost,127.0.0.1' };
  const drv = spawn('WebKitWebDriver', ['--port=' + PORT, '--host=127.0.0.1'], { env, stdio: 'ignore' });
  await sleep(900);
  const base = 'http://127.0.0.1:' + PORT;
  const req = async (method, p, body) => {
    const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (j.value && j.value.error) throw new Error(j.value.error + ': ' + j.value.message);
    return j.value;
  };
  const stop = async (sid) => { try { if (sid) await req('DELETE', '/session/' + sid); } catch { /* ignore */ } drv.kill(); xv.kill(); };
  let sid = null;
  const out = { url: URL_ };
  try {
    const s = await req('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'MiniBrowser', 'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } } } });
    sid = s.sessionId; const S = '/session/' + sid;
    const js = (fn, ...args) => req('POST', S + '/execute/sync', { script: 'return (' + fn.toString() + ').apply(null, arguments)', args });
    const jsAsync = (fn, ...args) => req('POST', S + '/execute/async', { script: '(' + fn.toString() + ').apply(null, arguments)', args });
    const shot = async (name) => { fs.writeFileSync(path.join(OUT, name), Buffer.from(await req('GET', S + '/screenshot'), 'base64')); };
    const procs = () => { try { return execSync("ps -eo pid,rss,comm | grep WebKitWebProc").toString().trim().split('\n').map((l) => l.trim().split(/\s+/)).map((m) => ({ pid: +m[0], mb: Math.round(+m[1] / 1024) })); } catch { return []; } };
    const rss = () => procs().reduce((m, p) => Math.max(m, p.mb), 0);

    await req('POST', S + '/window/rect', { x: 0, y: 0, width: 393, height: 952 });
    await req('POST', S + '/url', { url: URL_ });
    await sleep(4500);
    out.page = await js(function () {
      window.__errs = []; window.addEventListener('error', function (e) { window.__errs.push(String(e.message)); });
      window.addEventListener('unhandledrejection', function (e) { window.__errs.push('rejection: ' + String(e.reason)); });
      return { ua: navigator.userAgent.replace(/^.*AppleWebKit/, 'AppleWebKit'), width: innerWidth, height: innerHeight, dpr: devicePixelRatio, atlas: !!window.__atlas, nodes: document.querySelectorAll('[data-node]').length, zoom: window.__atlas ? +window.__atlas.view.k.toFixed(3) : null };
    });
    if (!out.page.atlas) throw new Error('the atlas did not start');
    const pids = JSON.stringify(procs().map((p) => p.pid)); out.memoryAtLoadMB = rss();
    let peak = 0; const samp = setInterval(() => { peak = Math.max(peak, rss()); }, 100);
    // the lines ease in over a number of frames, and frames are slow here: wait for them before the first picture
    for (let i = 0; i < 30; i++) { if (await js(function () { const a = window.__atlas; return !!a._off && !a._opAnim; })) break; await sleep(500); }
    await shot('webkit-landing.png');

    // one painted frame after an action (two animation frames), or 8s
    const frame = (src, arg) => jsAsync(function (src, arg, done) { (new Function('a', src))(arg); let fin = false; const end = function () { if (!fin) { fin = true; done(true); } }; requestAnimationFrame(function () { requestAnimationFrame(end); }); setTimeout(end, 8000); }, src, arg);
    for (const f of [1.25, 1.25, 0.8, 0.8, 0.8, 0.8, 1.25, 1.25, 1.25, 1.25, 1.25]) { await frame('window.__atlas.zoom(a)', f); await sleep(900); }
    await js(function () {
      const vp = document.querySelector('canvas').parentElement, cx = innerWidth / 2, cy = innerHeight * 0.45;
      const ev = function (type, id, x, target) { (target || vp).dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 11, clientX: x, clientY: cy, bubbles: true, cancelable: true })); };
      window.__pinch = { down: function (d) { ev('pointerdown', 11, cx - d); ev('pointerdown', 12, cx + d); }, move: function (d) { ev('pointermove', 11, cx - d); ev('pointermove', 12, cx + d); }, up: function (d) { ev('pointerup', 11, cx - d, window); ev('pointerup', 12, cx + d, window); } };
    });
    const pinch = async (d0, d1, steps) => { await frame('window.__pinch.down(a)', d0); for (let i = 1; i <= steps; i++) await frame('window.__pinch.move(a)', d0 + (d1 - d0) * i / steps); await frame('window.__pinch.up(a)', d1); await sleep(500); };
    await pinch(160, 50, 16); await pinch(50, 160, 16); await pinch(160, 50, 16); await pinch(50, 160, 16); await pinch(60, 160, 16);
    await sleep(700);
    out.afterZooming = await js(function () {
      const a = window.__atlas, K = [0, 0.16, 0.215, 0.29, 0.39, 0.52, 0.70, 0.92]; let t = 0; while (t < 7 && a.view.k >= K[t + 1]) t++;
      const w = document.querySelector('[data-lod]');
      return { zoom: +a.view.k.toFixed(3), tier: w ? w.dataset.lod : null, tierExpected: String(t), pinchStateCleared: !document.querySelector('.gx-perf') };
    });
    await shot('webkit-zoomed.png');
    await js(function () { window.__atlas.selectNode('shoegaze', false); });
    await sleep(2500);
    await shot('webkit-selected.png');
    out.selected = await js(function () { const p = document.querySelector('.gx-panel'), n = document.querySelector('.gx-card-name'); return { panel: !!p, title: n ? n.textContent : null }; });
    clearInterval(samp);
    out.errors = await js(function () { return window.__errs; });
    out.peakMemoryMB = peak;
    out.webProcessSurvived = JSON.stringify(procs().map((p) => p.pid)) === pids;
    out.ok = out.webProcessSurvived && out.errors.length === 0 && out.afterZooming.tier === out.afterZooming.tierExpected && out.afterZooming.pinchStateCleared && out.selected.panel;
  } catch (e) {
    out.ok = false; out.failure = String(e.message || e).slice(0, 300);
  }
  await stop(sid);
  console.log(JSON.stringify(out, null, 1));
  process.exit(out.ok ? 0 : 1);
}
main();
