// node pin-check.js url [W H] : reproduces the "hero pinned 34 px too low" fault. ScrollTrigger measures the hero again on load, on font load and
// on resize; if that happens while the intro still has the hero scaled up (1.08 -> 1 in the first 2 s), the pin gets a wrong offset.
// Here a resize event is sent the moment the motion script starts, so the re-measure lands inside the intro every time.
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, w = 1440, h = 860] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.addInitScript((delay) => {
    if (delay < 0) return;                      // DELAY=-1: no forced resize, just watch a natural load
    const iv = setInterval(() => {
      if (!document.documentElement || !document.documentElement.classList.contains('motion-on')) return;
      clearInterval(iv); window.__motionAt = performance.now();
      setTimeout(() => dispatchEvent(new Event('resize')), delay);
    }, 5);
  }, +(process.env.DELAY || 0));
  await p.addInitScript(() => { addEventListener('load', () => { window.__loadAt = performance.now(); }); document.addEventListener('DOMContentLoaded', () => document.fonts.ready.then(() => { window.__fontsAt = performance.now(); })); });
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  if (process.env.MOTION_BUNDLE) await p.route('**/js/motion.min.js', r => r.fulfill({ body: fs.readFileSync(process.env.MOTION_BUNDLE), contentType: 'application/javascript' }));
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  const m = () => p.evaluate(() => { const h = document.querySelector('.hero'), cs = getComputedStyle(h); return { now: Math.round(performance.now()), motionAt: window.__motionAt && Math.round(window.__motionAt), loadAt: window.__loadAt && Math.round(window.__loadAt), fontsAt: window.__fontsAt && Math.round(window.__fontsAt), heroTop: +h.getBoundingClientRect().top.toFixed(2), position: cs.position, top: cs.top, transform: cs.transform, scrollY }; });
  for (const t of [300, 1200, 3000, 6000]) { await p.waitForTimeout(t === 300 ? 300 : t - [300, 1200, 3000, 6000][[300, 1200, 3000, 6000].indexOf(t) - 1]); console.log(JSON.stringify(await m())); }
  await b.close();
})();
