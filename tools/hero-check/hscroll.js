// node hscroll.js url outPrefix W H "0,300,600,..." [bundle] : hero frames while scrolling (normal motion) -> outPrefix_<i>.png  (LOOK=print|live, DSF=2)
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, out, w, h, ys, bundle] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DSF || 1) });
  const p = await ctx.newPage();
  const errs = [];
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.text().slice(0, 400)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  if (bundle && bundle !== '-') await p.route('**/js/hero3d.min.js', r => r.fulfill({ body: fs.readFileSync(bundle), contentType: 'application/javascript' }));
  // LOOK=print: 版画のまま（自動で実写へ変わらない）。LOOK=live: 最初から実写。3Dが動き出す前に、キャンバスの data-* に書いておく
  if (process.env.LOOK) await p.addInitScript((look) => {
    document.addEventListener('DOMContentLoaded', () => {
      const c = document.getElementById('hero3d');
      if (look === 'live') c.dataset.look = 'live'; else c.dataset.auto = 'off';
    });
  }, process.env.LOOK);
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelector('.hero')?.classList.contains('ready'), null, { timeout: 60000 }).catch(() => errs.push('hero never became ready'));
  await p.waitForTimeout(+(process.env.WAIT || 5000));
  await p.mouse.move(+w / 2, +h / 2);
  let cur = 0, i = 0;
  for (const y of ys.split(',').map(Number)) {
    let d = y - cur;
    while (Math.abs(d) > 0) { const s = Math.sign(d) * Math.min(Math.abs(d), 120); await p.mouse.wheel(0, s); d -= s; await p.waitForTimeout(40); }
    cur = y;
    await p.waitForTimeout(1800);
    const sy = await p.evaluate(() => Math.round(scrollY));
    await p.screenshot({ path: `${out}_${i}.png` });
    console.log(i, 'wheel to', y, 'scrollY', sy); i++;
  }
  console.log('errors:', JSON.stringify(errs.slice(0, 6)));
  await b.close();
})();
