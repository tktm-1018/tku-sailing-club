// node switch-auto.js url outDir W H : with motion on, follows the automatic print -> white flash -> live switch and saves a strip of screenshots
// around it, each with the flash layer's opacity and the look at that moment.
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, out, w, h] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, isMobile: +w < 700, hasTouch: +w < 700 });
  const p = await ctx.newPage();
  const errs = [];
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.text().slice(0, 500)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelector('.hero')?.classList.contains('ready'), null, { timeout: 90000 }).catch(() => errs.push('hero never became ready'));
  const t0 = Date.now();
  const st = () => p.evaluate(() => {
    const hero = document.querySelector('.hero'), fl = [...hero.children].find(e => e.getAttribute('aria-hidden') === 'true' && e.style.background);
    return { look: hero.classList.contains('live') ? 'live' : 'print', flash: fl ? +getComputedStyle(fl).opacity : -1, w: hero.querySelector('canvas').width };
  });
  // wait until the flash begins (or 40 s), then shoot as fast as possible until it has faded
  let s = await st(), i = 0, seenFlash = false;
  while (Date.now() - t0 < 40000) { s = await st(); if (s.flash > 0.02) break; await p.waitForTimeout(40); }
  console.log('flash began at', Date.now() - t0, JSON.stringify(s));
  for (; i < +(process.env.SHOTS || 6); i++) {
    const before = await st();
    await p.screenshot({ path: `${out}/f${String(i).padStart(2, '0')}.png` });
    const after = await st();
    console.log(i, 'at', Date.now() - t0, 'flash', before.flash.toFixed(2), '->', after.flash.toFixed(2), before.look, '->', after.look);
    if (after.flash > 0.02) seenFlash = true;
    if (seenFlash && after.flash < 0.01 && after.look === 'live') break;
  }
  await p.waitForTimeout(2500);
  await p.screenshot({ path: `${out}/end.png` });
  // keep watching: on a slow machine the guard lowers the resolution of the live look and, after an automatic switch, goes back to the print
  for (let k = 0; k < +(process.env.WATCH || 0); k++) { await p.waitForTimeout(5000); console.log('watch at', Date.now() - t0, JSON.stringify(await st())); }
  if (process.env.WATCH) await p.screenshot({ path: `${out}/watch_end.png` });
  console.log('end', JSON.stringify(await st()), 'errors:', JSON.stringify(errs.slice(0, 6)));
  await b.close();
})();
