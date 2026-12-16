// node wdbg2.js "yaw,pitch,dist" W H : one large still of the wave from the given direction -> /tmp/dbg2_normal.png (for close inspection of the back)
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [yaw, pitch, dist] = (process.argv[2] || '88,4,22').split(',').map(Number);
  const W = +(process.argv[3] || 2400), H = +(process.argv[4] || 1500);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  p.on('pageerror', e => console.log('ERR', e.message));
  p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('CONSOLE', m.text().slice(0, 600)); });
  await p.goto('http://localhost:8140/index.html#still=1&nogrid=1');
  await p.waitForFunction('window.__wave && window.__wave.ready', null, { timeout: 30000 });
  await p.addStyleTag({ content: '.bar,.hint{display:none}' });
  await p.waitForTimeout(1200);
  await p.evaluate(([y, pt, d]) => window.__wave.view(y, pt, d || 46, 0), [yaw, pitch, dist]);
  await p.waitForTimeout(400); fs.writeFileSync('/tmp/dbg2_normal.png', await p.screenshot());
  await b.close(); console.log('ok');
})();
