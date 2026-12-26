// node boat-layer.js W H outPrefix : the boat of the top-page 3D scene (print look) alone, for laying over the hero video.
// Writes <out>_full.png (the whole scene at that moment), <out>_k.png and <out>_w.png (the boat alone on black and on white; the sea is
// drawn in the backdrop's colour, so the hull is cut at the waterline). boat-matte.py turns the pair into one transparent picture.
// env T=seconds after the 3D first appears (default 4.5: the hull is clear of the swells), DSF, BUNDLE=path of the scratch bundle.
// Needs the scratch bundle described in still.js (window.__hero) and the repository served on 8150.
const { chromium } = require('/home/claude/tools/node_modules/playwright-core');
const fs = require('fs');
(async () => {
  const [w, h, out] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DSF || 1) });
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
  await p.addStyleTag({ content: '.hero-content,.header,.hero-scroll,.hero-shout,.curtain,.progress,.cursor,.hero-look,.float-cta{visibility:hidden!important}.hero::after,.hero::before{display:none!important}.hero canvas{transition:none!important;opacity:1!important}' });
  const T = +(process.env.T || 4.5);
  for (let t = 0; t < T - 1e-6; t += 0.05) await p.evaluate(() => { window.__tick(50); });
  await p.waitForTimeout(150);
  const box = await p.evaluate(() => { const r = document.getElementById('hero3d').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  await p.screenshot({ path: out + '_full.png', clip: box });
  // the boat alone: everything else hidden, drawn on black and then on white
  for (const [name, v] of [['k', 0], ['w', 1]]) {
    await p.evaluate((v) => {
      const H = window.__hero;
      for (const o of [H.printSky, H.fuji, H.greatWave, H.gulls, H.spray]) o.visible = false;
      const flat = H.scene.background.clone().setRGB(v, v, v);
      // the sea is drawn after the boat (renderOrder 2) and covers the hull below the waterline, so it must still be drawn: in the backdrop's colour
      const m = H.ocean.material;
      m.uniforms.uFlat = { value: flat };
      m.fragmentShader = 'uniform vec3 uFlat; void main() { gl_FragColor = vec4(uFlat, 1.0); }';
      m.needsUpdate = true;
      H.scene.background = flat;
      H.renderer.render(H.scene, H.camera);
    }, v);
    await p.waitForTimeout(250);
    await p.screenshot({ path: `${out}_${name}.png`, clip: box });
  }
  console.log(JSON.stringify({ box, errs: errs.slice(0, 5) }));
  await b.close();
})();
