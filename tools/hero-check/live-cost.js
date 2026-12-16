// node live-cost.js url W H : rough cost of each part of the live look (software rendering): average frame interval with parts switched off.
// Uses a scratch bundle /home/claude/scratch/prof/hero3d.prof.js that exposes the scene as window.__hero: copy src/ to a scratch folder, add
//   window.__hero = { scene, renderer, camera, get kit() { return kit; }, get liveOcean() { return liveOcean; }, get liveFuji() { return liveFuji; }, greatWave, boat, gulls, spray };
// just before the last "return {" of initHero3D, and bundle it with esbuild as usual. LOOK=print measures the print look.
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, w, h] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  await p.route('**/js/hero3d.min.js', r => r.fulfill({ body: fs.readFileSync('/home/claude/scratch/prof/hero3d.prof.js'), contentType: 'application/javascript' }));
  await p.goto(url + '#look=' + (process.env.LOOK || 'live'), { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelector('.hero')?.classList.contains('ready'), null, { timeout: 90000 });
  await p.waitForTimeout(3000);
  const measure = (n) => p.evaluate((n) => new Promise((res) => {
    const gl = window.__hero.renderer.getContext(); let i = -1, t0 = 0;
    const f = (t) => { gl.finish(); if (i < 0) t0 = performance.now(); if (++i >= n) return res((performance.now() - t0) / n); requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }), n);
  const N = +(process.env.N || 3);
  const run = async (name, off, on) => {
    await p.evaluate(off); await p.waitForTimeout(300);
    const ms = await measure(N);
    console.log(name.padEnd(34), ms.toFixed(0), 'ms/frame');
    if (on) await p.evaluate(on);
    return ms;
  };
  await run('everything', '0');
  if ((process.env.LOOK || 'live') === 'live') {
    await run('without the sky dome', 'window.__hero.kit.sky.visible=false', 'window.__hero.kit.sky.visible=true');
    await run('without the sea', 'window.__hero.liveOcean.visible=false', 'window.__hero.liveOcean.visible=true');
    await run('without the great wave', 'window.__hero.greatWave.visible=false', 'window.__hero.greatWave.visible=true');
    await run('without the boat', 'window.__hero.boat.visible=false', 'window.__hero.boat.visible=true');
    await run('without the finishing pass', 'window.__f=window.__hero.kit.finish.render; window.__hero.kit.finish.render=()=>{}', 'window.__hero.kit.finish.render=window.__f');
    await run('without the per-frame bakes', 'window.__u=window.__hero.kit.update; window.__hero.kit.update=()=>{}', 'window.__hero.kit.update=window.__u');
    await run('nothing but the bakes + finish', 'for (const o of [window.__hero.kit.sky, window.__hero.liveOcean, window.__hero.greatWave, window.__hero.boat, window.__hero.liveFuji, window.__hero.gulls]) o.visible=false');
  }
  await b.close();
})();
