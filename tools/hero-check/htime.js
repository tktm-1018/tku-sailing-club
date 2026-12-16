// node htime.js url outPrefix W H "0.3,1,2,3.5,6,9" : hero frames at the given seconds after the 3D first appears (normal motion)
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, out, w, h, ts] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errs = [];
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.text().slice(0, 400)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelector('.hero')?.classList.contains('ready'), null, { timeout: 60000 }).catch(() => errs.push('hero never became ready'));
  const t0 = Date.now(); let i = 0;
  for (const t of ts.split(',').map(Number)) {
    const wait = t * 1000 - (Date.now() - t0); if (wait > 0) await p.waitForTimeout(wait);
    await p.screenshot({ path: `${out}_${i}.png` }); console.log(i, 'at', ((Date.now() - t0) / 1000).toFixed(2), 's'); i++;
  }
  console.log('errors:', JSON.stringify(errs.slice(0, 6)));
  await b.close();
})();
