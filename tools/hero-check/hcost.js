// node hcost.js url W H "a-b,c-d,..." : rough drawing cost of the hero (software rendering). Steps the page clock in 50 ms ticks and, inside the
// given time windows (seconds after the 3D appears), waits for the GPU after every frame (a 1-pixel readPixels) and reports ms per frame.
// LOOK=print keeps the print look. Compare two builds by running it on both.
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, w, h, wins] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await (await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 })).newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  // the same four random numbers over and over, so that both builds place every random thing (spray dots, gulls) alike (see print-same.js)
  await p.addInitScript(() => { const q = [0.137, 0.713, 0.421, 0.886]; let i = 0; Math.random = () => q[i++ & 3]; });
  await p.addInitScript(() => {
    let q = [], id = 0, now = 1000;
    window.requestAnimationFrame = (cb) => { q.push([++id, cb]); return id; };
    window.cancelAnimationFrame = (i) => { q = q.filter((e) => e[0] !== i); };
    window.__tick = (ms) => { now += ms; const run = q; q = []; for (const [, cb] of run) { try { cb(now); } catch (e) { console.error('tick', e.message); } } return now; };
  });
  if (process.env.LOOK) await p.addInitScript((look) => {
    document.addEventListener('DOMContentLoaded', () => { const c = document.getElementById('hero3d'); if (look === 'live') c.dataset.look = 'live'; else c.dataset.auto = 'off'; });
  }, process.env.LOOK);
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  await p.goto(url, { waitUntil: 'load' });
  let ready = false;
  for (let i = 0; i < 600 && !ready; i++) { ready = await p.evaluate(() => { window.__tick(16); return !!document.querySelector('.hero')?.classList.contains('ready'); }); if (!ready) await p.waitForTimeout(100); }
  let t = 0;
  for (const win of wins.split(',')) {
    const [a, c] = win.split('-').map(Number);
    while (t < a - 1e-6) { await p.evaluate(() => { window.__tick(50); }); t += 0.05; }
    const n = Math.round((c - a) / 0.05);
    const ms = await p.evaluate((n) => {
      const gl = document.getElementById('hero3d').getContext('webgl2'), px = new Uint8Array(4), per = [];
      for (let i = 0; i < n; i++) { const t0 = performance.now(); window.__tick(50); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); per.push(performance.now() - t0); }
      per.sort((x, y) => x - y);
      return { mean: per.reduce((s, x) => s + x, 0) / n, median: per[n >> 1], max: per[n - 1] };
    }, n);
    t += n * 0.05;
    console.log(`${win} s: ${n} frames, mean ${ms.mean.toFixed(1)} ms, median ${ms.median.toFixed(1)} ms, max ${ms.max.toFixed(1)} ms`);
  }
  console.log('errors', JSON.stringify(errs.slice(0, 4)));
  await b.close();
})();
