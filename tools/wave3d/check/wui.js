// node wui.js W H tag : exercises the viewer UI and saves screenshots /tmp/ui_<tag>_<n>.png
const { chromium } = require('playwright-core');
(async () => {
  const W = +(process.argv[2] || 1280), H = +(process.argv[3] || 800), tag = process.argv[4] || 'd', touch = process.argv[5] === 'touch';
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('ERR', e.message));
  p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('CONSOLE', m.text().slice(0, 300)); if (m.type() === 'warning') console.log('WARN', m.text().slice(0, 200)); });
  await p.goto('http://localhost:8140/index.html');
  await p.waitForFunction('window.__wave && window.__wave.ready', null, { timeout: 30000 });
  let n = 0; const shot = async (label) => { await p.screenshot({ path: `/tmp/ui_${tag}_${n}.png` }); console.log(n++, label); };
  const cam = () => p.evaluate(() => { const c = window.__wave.camera.position, t = window.__wave.controls.target; return [c.x, c.y, c.z, t.x, t.y, t.z].map(v => +v.toFixed(2)); });
  await p.waitForTimeout(2500); await shot('playing, home');
  await p.click('#check'); await p.waitForTimeout(1200); await shot('overlay 0.5 ' + await p.evaluate("document.getElementById('play').textContent + ' ov=' + document.getElementById('ov').value"));
  await p.click('#check'); await p.waitForTimeout(400);
  await p.click('#play'); await p.waitForTimeout(300);
  await p.click('#right'); await p.waitForTimeout(1100); await shot('right ' + JSON.stringify(await cam()));
  await p.click('#side'); await p.waitForTimeout(1100); await shot('side ' + JSON.stringify(await cam()));
  await p.click('#back'); await p.waitForTimeout(1100); await shot('back ' + JSON.stringify(await cam()));
  await p.click('#top'); await p.waitForTimeout(1100); await shot('top ' + JSON.stringify(await cam()));
  await p.click('#home'); await p.waitForTimeout(1100);
  // drag: rotate by mouse
  await p.mouse.move(W / 2, H / 2); await p.mouse.down(); await p.mouse.move(W / 2 - 160, H / 2 - 40, { steps: 8 }); await p.mouse.up();
  await p.waitForTimeout(700); await shot('after drag ' + JSON.stringify(await cam()));
  await p.mouse.move(W * 0.7, H * 0.35); await p.mouse.wheel(0, -600); await p.waitForTimeout(900); await shot('after wheel in ' + JSON.stringify(await cam()));
  await p.click('#home'); await p.waitForTimeout(1100); await shot('home again ' + JSON.stringify(await cam()));
  await b.close();
})();
