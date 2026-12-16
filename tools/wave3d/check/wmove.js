// node wmove.js "yaw,pitch,dist" W H "t1,t2,..."  -> /tmp/mv_i.png : frames of the moving wave at fixed times
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [yaw, pitch, dist] = (process.argv[2] || '0,0,46').split(',').map(Number);
  const W = +(process.argv[3] || 1200), H = +(process.argv[4] || 740), times = (process.argv[5] || '0,0.9,1.8,2.7').split(',').map(Number);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('http://localhost:8140/index.html#still=1&nogrid=1');
  await p.waitForFunction('window.__wave && window.__wave.ready', null, { timeout: 30000 });
  await p.addStyleTag({ content: '.bar,.hint{display:none}' });
  await p.waitForTimeout(1200);
  await p.evaluate(([y, pt, d]) => window.__wave.view(y, pt, d || 46, 0), [yaw, pitch, dist]);
  for (let i = 0; i < times.length; i++) {
    await p.evaluate((t) => { const w = window.__wave.wave; w.userData.uniforms.uMove.value = 1; w.userData.update = () => {}; w.userData.uniforms.uTime.value = t; }, times[i]);
    await p.waitForTimeout(300);
    fs.writeFileSync(`/tmp/mv_${i}.png`, await p.screenshot());
  }
  await b.close(); console.log('ok', times.length);
})();
