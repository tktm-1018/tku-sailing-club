// node hintro.js url outPrefix W H slow "t1,t2,..." : frames of the entrance, with the page's animation clock slowed `slow` times
// (times are in the page's own seconds after the 3D first appears)
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, out, w, h, slow, ts] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errs = [];
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.text().slice(0, 400)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.addInitScript((S) => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => raf((t) => cb(t / S)); }, +slow);
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelector('.hero')?.classList.contains('ready'), null, { timeout: 90000 }).catch(() => errs.push('hero never became ready'));
  const t0 = Date.now(); let i = 0;
  for (const t of ts.split(',').map(Number)) {
    const wait = t * 1000 * +slow - (Date.now() - t0); if (wait > 0) await p.waitForTimeout(wait);
    await p.screenshot({ path: `${out}_${i}.png` }); console.log(i, 'page time', ((Date.now() - t0) / 1000 / +slow).toFixed(2), 's'); i++;
  }
  console.log('errors:', JSON.stringify(errs.slice(0, 6)));
  await b.close();
})();
