// node wshot.js out.png "yaw,pitch,dist;yaw,pitch,dist;..." [W H] [hash]   -> one sheet with all views (still pose)
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const out = process.argv[2], views = (process.argv[3] || '0,0,46').split(';').map(s => s.split(',').map(Number));
  const W = +(process.argv[4] || 800), H = +(process.argv[5] || 500), hash = process.argv[6] || 'still=1';
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  p.on('pageerror', e => console.log('ERR', e.message));
  p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
  await p.goto('http://localhost:8140/index.html#' + hash);
  await p.waitForFunction('window.__wave && window.__wave.ready', null, { timeout: 30000 });
  await p.addStyleTag({ content: '.bar,.hint{display:none}' });
  await p.waitForTimeout(1500);
  const shots = [];
  for (const [yaw, pitch, dist] of views) {
    await p.evaluate(([y, pt, d]) => window.__wave.view(y, pt, d || 46, 0), [yaw, pitch, dist]);
    await p.waitForTimeout(350);
    shots.push(await p.screenshot());
  }
  await b.close();
  fs.writeFileSync('/tmp/_shots.json', JSON.stringify(shots.map(s => s.toString('base64'))));
  console.log('shots', shots.length);
})();
