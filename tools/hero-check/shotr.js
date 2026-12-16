// node shotr.js url out W H [bundle] [scrollY] : hero screenshot with "reduce motion" on (a still, repeatable pose: no intro, no heave). DSF=2 で2倍の細かさ。
// bundle: optional path of another js/hero3d.min.js to serve instead (for before/after comparisons)
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, out, w, h, bundle, sy] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DSF || 1), reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.text().slice(0, 400)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  if (bundle && bundle !== '-') await p.route('**/js/hero3d.min.js', r => r.fulfill({ body: fs.readFileSync(bundle), contentType: 'application/javascript' }));
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelector('.hero')?.classList.contains('ready'), null, { timeout: 60000 }).catch(() => errs.push('hero never became ready'));
  await p.waitForTimeout(+(process.env.WAIT || 2500));
  if (sy) { await p.evaluate((y) => window.scrollTo(0, +y), sy); await p.waitForTimeout(2500); }
  await p.screenshot({ path: out });
  console.log('errors:', JSON.stringify(errs.slice(0, 6)));
  await b.close();
})();
