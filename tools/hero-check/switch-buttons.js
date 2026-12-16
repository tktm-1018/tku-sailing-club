// node switch-buttons.js url outDir W H : with motion on, presses 実写 before the automatic switch, then 版画, and checks that the look follows the
// buttons, that the white flash comes and goes each time, and that the page does not switch by itself afterwards.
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
    return { look: hero.classList.contains('live') ? 'live' : 'print', flash: +(+getComputedStyle(fl).opacity).toFixed(2), flashTarget: fl.style.opacity, top: hero.getBoundingClientRect().top, scrollY, vh: innerHeight,
      pressed: [...document.querySelectorAll('.hero-look button')].filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.dataset.look).join(',') };
  });
  const press = (look) => p.evaluate((l) => document.querySelector('.hero-look button[data-look="' + l + '"]').click(), look);
  const until = async (f, ms) => { const t = Date.now(); let s; while (Date.now() - t < ms) { s = await st(); if (f(s)) return s; await p.waitForTimeout(60); } return s; };
  await p.waitForTimeout(1500);
  console.log('start at', Date.now() - t0, JSON.stringify(await st()));
  await press('live');
  console.log('just after pressing 実写', JSON.stringify(await st()));
  console.log('once live', JSON.stringify(await until(s => s.look === 'live', 30000)), 'at', Date.now() - t0);
  console.log('flash gone', JSON.stringify(await until(s => s.flash < 0.01 && s.flashTarget === '0', 30000)), 'at', Date.now() - t0);
  await p.screenshot({ path: `${out}/t_live.png` });
  await press('print');
  console.log('just after pressing 版画', JSON.stringify(await st()));
  console.log('once print', JSON.stringify(await until(s => s.look === 'print', 30000)), 'at', Date.now() - t0);
  console.log('flash gone', JSON.stringify(await until(s => s.flash < 0.01 && s.flashTarget === '0', 30000)), 'at', Date.now() - t0);
  await p.screenshot({ path: `${out}/t_print.png` });
  // the automatic switch (6.5 s after the intro) must not happen once the visitor has chosen
  await p.waitForTimeout(Math.max(0, 12000 - (Date.now() - t0)));
  console.log('at', Date.now() - t0, JSON.stringify(await st()));
  // what the flash layer covers: hold it half-way and take a picture
  await p.evaluate(() => { const hero = document.querySelector('.hero'), fl = [...hero.children].find(e => e.getAttribute('aria-hidden') === 'true' && e.style.background); fl.style.transition = 'none'; fl.style.opacity = '0.6'; });
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${out}/t_flash60.png` });
  console.log('errors:', JSON.stringify(errs.slice(0, 6)));
  await b.close();
})();
