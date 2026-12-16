// node pin-scroll.js url : the pinned hero while scrolling (motion on): where the hero sits and how tall the pin spacer is at several scroll positions
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, w = 1440, h = 860] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  await p.goto(url + '#look=print', { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelector('.hero')?.classList.contains('ready'), null, { timeout: 90000 });
  await p.waitForTimeout(4000);
  const out = [];
  for (const y of [0, 300, 700, 1100, 1118, 1400, 2200, 0]) {
    await p.evaluate((y) => window.scrollTo(0, y), y);
    await p.waitForTimeout(2600);
    out.push(await p.evaluate(() => { const h = document.querySelector('.hero'), sp = h.parentElement, cs = getComputedStyle(h), c = document.querySelector('.hero-content'); return { scrollY: Math.round(scrollY), heroTop: +h.getBoundingClientRect().top.toFixed(1), position: cs.position, spacerH: Math.round(sp.getBoundingClientRect().height), spacerClass: sp.className, contentOpacity: +(+getComputedStyle(c).opacity).toFixed(2), docH: document.documentElement.scrollHeight }; }));
  }
  out.forEach(o => console.log(JSON.stringify(o)));
  await b.close();
})();
