// node wdiag.js "yaw,pitch,dist" W H  -> /tmp/diag_<name>.png for several hide sets (which surfaces produce what we see)
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [yaw, pitch, dist] = (process.argv[2] || '0,48,34').split(',').map(Number);
  const W = +(process.argv[3] || 1500), H = +(process.argv[4] || 900);
  const sets = JSON.parse(process.argv[5] || '{"all":[],"noWallFront":[1],"noFoamUnder":[2],"noFoamOuter":[3],"noWallBack":[0],"onlyOuter":[0,1,2,4],"onlyWallFront":[0,2,3,4]}');
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('http://localhost:8140/index.html#still=1&nogrid=1');
  await p.waitForFunction('window.__wave && window.__wave.ready', null, { timeout: 30000 });
  await p.addStyleTag({ content: '.bar,.hint{display:none}' });
  await p.waitForTimeout(1200);
  await p.evaluate(([y, pt, d]) => window.__wave.view(y, pt, d || 46, 0), [yaw, pitch, dist]);
  for (const [name, hide] of Object.entries(sets)) {
    await p.evaluate((hide) => { window.__wave.wave.children.forEach((m, i) => { m.visible = !hide.includes(i); }); }, hide);
    await p.waitForTimeout(300);
    fs.writeFileSync(`/tmp/diag_${name}.png`, await p.screenshot());
  }
  await b.close(); console.log('ok');
})();
