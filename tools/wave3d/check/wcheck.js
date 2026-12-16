// node wcheck.js [W H] [hash]: press the viewer's own check button and print its result (+ screenshot /tmp/wcheck.png)
const { chromium } = require('playwright-core');
(async () => {
  const W = +(process.argv[2] || 1280), H = +(process.argv[3] || 800), hash = process.argv[4] || '';
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  p.on('pageerror', e => console.log('ERR', e.message));
  p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });
  await p.goto('http://localhost:8140/index.html#' + hash);
  await p.waitForFunction('window.__wave && window.__wave.ready', null, { timeout: 30000 });
  await p.waitForTimeout(1500);
  const t0 = Date.now();
  await p.click('#test');
  await p.waitForFunction('window.__wave.check', null, { timeout: 60000 });
  console.log('check', JSON.stringify(await p.evaluate('window.__wave.check')), (Date.now() - t0) + 'ms');
  console.log('text:', await p.evaluate("document.getElementById('res').textContent"));
  await p.waitForTimeout(800);
  await p.screenshot({ path: '/tmp/wcheck.png' });
  const sz = await p.evaluate("[document.getElementById('c').width, document.getElementById('c').height, window.__wave.wave.userData.uniforms.uMove.value, window.__wave.wave.userData.uniforms.uGrain.value]");
  console.log('canvas after', sz);
  await b.close();
})();
