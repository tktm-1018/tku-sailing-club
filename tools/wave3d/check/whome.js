// After dragging / zooming, the 正面 button must return to exactly the same picture as a fresh page (no leftover drift).
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const W = 1280, H = 800;
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('http://localhost:8140/index.html#still=1');
  await p.waitForFunction('window.__wave && window.__wave.ready', null, { timeout: 30000 });
  await p.waitForTimeout(2000);
  fs.writeFileSync('/tmp/home_a.png', await p.screenshot());
  const state = () => p.evaluate(() => { const w = window.__wave; return { pos: w.camera.position.toArray(), tg: w.controls.target.toArray(), quat: w.camera.quaternion.toArray(), view: w.camera.view && [w.camera.view.offsetX, w.camera.view.offsetY] }; });
  console.log('fresh', JSON.stringify(await state()));
  for (let k = 0; k < 3; k++) {
    await p.mouse.move(W / 2, H / 2); await p.mouse.down(); await p.mouse.move(W / 2 - 300 + 90 * k, H / 2 + 120 - 60 * k, { steps: 5 }); await p.mouse.up();
    await p.mouse.move(W * 0.3, H * 0.4); await p.mouse.wheel(0, -500);
    await p.mouse.down({ button: 'right' }); await p.mouse.move(W * 0.4, H * 0.5, { steps: 4 }); await p.mouse.up({ button: 'right' });
    await p.click(k === 1 ? '#check' : '#home');      // immediately, while the drag inertia is still running
    await p.waitForTimeout(1500);
    if (k === 1) { await p.evaluate(() => window.__wave.setOverlay(0)); await p.waitForTimeout(300); }
    console.log('after round', k, JSON.stringify(await state()));
    fs.writeFileSync(`/tmp/home_b${k}.png`, await p.screenshot());
  }
  await b.close();
})();
