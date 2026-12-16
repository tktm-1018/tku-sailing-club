// node look-shot.js url out W H [look] [extraHash] : hero screenshot of the canvas only (page text hidden unless TEXT=1), reduced motion, look forced by hash
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, out, w, h, look = 'live', extra = ''] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DSF || 1), reducedMotion: process.env.MOTION ? 'no-preference' : 'reduce' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.text().slice(0, 600)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  const t0 = Date.now();
  await p.goto(url + '#look=' + look + (extra ? '&' + extra : ''), { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelector('.hero')?.classList.contains('ready'), null, { timeout: 90000 }).catch(() => errs.push('hero never became ready'));
  const t1 = Date.now();
  await p.waitForTimeout(+(process.env.WAIT || 2500));
  if (!process.env.TEXT) await p.addStyleTag({ content: '.hero-content,.header,.hero-scroll,.hero-shout,.curtain,.progress,.cursor{visibility:hidden!important}.hero::after{display:none!important}' });
  await p.waitForTimeout(400);
  const clip = process.env.CLIP ? (([x, y, width, height]) => ({ x, y, width, height }))(process.env.CLIP.split(',').map(Number)) : undefined;
  await p.screenshot({ path: out, clip });
  console.log('ready ms', t1 - t0, 'errors:', JSON.stringify(errs.slice(0, 6)));
  await b.close();
})();
