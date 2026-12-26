// node still.js W H outPrefix : clean stills of the top-page scene in the print look, for the hero video (text hidden; <out>_boat.png with the
// boat, <out>_clean.png without the boat, gulls and spray). The viewport height that gives an exact 16:9 canvas at 1920 wide is 1083.
// env REDUCE=1 (reduced motion: the wave is exactly the print), T=seconds to advance first, DSF, BUNDLE=path of the scratch bundle.
// Uses a scratch bundle that exposes the scene as window.__hero: copy src/ to a scratch folder, add after "scene.add(fuji);" in hero3d.js
//   window.__hero = { scene, renderer, camera, greatWave, boat, gulls, spray, ocean, fuji, printSky };
// and bundle it with esbuild as in the normal build. Serve the repository on 8150 first.
const { chromium } = require('/home/claude/tools/node_modules/playwright-core');
const fs = require('fs');
(async () => {
  const [w, h, out] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DSF || 1), reducedMotion: process.env.REDUCE ? 'reduce' : 'no-preference' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.text().slice(0, 300)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.addInitScript(() => {
    let q = [], id = 0, now = 1000;
    window.requestAnimationFrame = (cb) => { q.push([++id, cb]); return id; };
    window.cancelAnimationFrame = (i) => { q = q.filter((e) => e[0] !== i); };
    window.__tick = (ms) => { now += ms; const run = q; q = []; for (const [, cb] of run) { try { cb(now); } catch (e) { console.error('tick', e.message); } } return now; };
    document.addEventListener('DOMContentLoaded', () => { document.getElementById('hero3d').dataset.auto = 'off'; });
  });
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  await p.route('**/js/hero3d.min.js', r => r.fulfill({ body: fs.readFileSync(process.env.BUNDLE || '/home/claude/scratch/vid/build/hero3d.still.js'), contentType: 'application/javascript' }));
  await p.goto('http://127.0.0.1:8150/redesign.html', { waitUntil: 'load' });
  let ready = false;
  for (let i = 0; i < 600 && !ready; i++) {
    ready = await p.evaluate(() => { window.__tick(16); return !!document.querySelector('.hero')?.classList.contains('ready'); });
    if (!ready) await p.waitForTimeout(100);
  }
  if (!ready) errs.push('hero never became ready');
  await p.addStyleTag({ content: '.hero-content,.header,.hero-scroll,.hero-shout,.curtain,.progress,.cursor,.look-switch,.hero-look{visibility:hidden!important}.hero::after,.hero::before{display:none!important}' });
  const T = +(process.env.T || 0);
  for (let t = 0; t < T - 1e-6; t += 0.05) await p.evaluate(() => { window.__tick(50); });
  await p.evaluate(() => { window.__tick(16); });
  await p.waitForTimeout(100);
  const box = await p.evaluate(() => { const r = document.getElementById('hero3d').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  console.log('canvas box', JSON.stringify(box));
  await p.screenshot({ path: out + '_boat.png', clip: box });
  await p.evaluate(() => { const H = window.__hero; H.boat.visible = false; H.gulls.visible = false; H.spray.visible = false; window.__tick(16); });
  await p.waitForTimeout(100);
  await p.screenshot({ path: out + '_clean.png', clip: box });
  const info = await p.evaluate(() => { const H = window.__hero; return { cam: H.camera.position.toArray(), fov: H.camera.fov, aspect: H.camera.aspect, kids: H.scene.children.map(c => c.type + ':' + (c.name || '') + ':' + c.visible) }; });
  console.log(JSON.stringify(info));
  await b.close();
  console.log('errors', JSON.stringify(errs.slice(0, 5)));
})();
