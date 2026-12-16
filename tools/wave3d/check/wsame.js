// node wsame.js portA portB "yaw,pitch,dist[,time];..." [W H] [hash] : render the same views from two builds of the viewer
// (still pose) into /tmp/same; wsame.py then counts the pixels that differ. Used to prove that a change of the data
// format leaves every view as it was.
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [pa, pb] = [process.argv[2], process.argv[3]];
  const views = process.argv[4].split(';').map(s => s.split(',').map(Number));
  const W = +(process.argv[5] || 1000), H = +(process.argv[6] || 640), hash = process.argv[7] || 'still=1';
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const open = async (port) => {
    const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    p.on('pageerror', e => console.log('ERR', port, e.message));
    await p.goto('http://localhost:' + port + '/index.html#' + hash);
    await p.waitForFunction('window.__wave && window.__wave.ready', null, { timeout: 30000 });
    await p.addStyleTag({ content: '.bar,.hint{display:none}' });
    await p.waitForTimeout(1500);
    return p;
  };
  const A = await open(pa), B = await open(pb);
  fs.mkdirSync('/tmp/same', { recursive: true });
  let i = 0;
  for (const v of views) {
    const shot = async (p, name) => {
      await p.evaluate(([y, pt, d, t]) => {
        window.__wave.view(y, pt, d || 46, 0);
        if (t !== undefined) { const w = window.__wave.wave; w.userData.uniforms.uMove.value = 1; w.userData.update = () => {}; w.userData.uniforms.uTime.value = t; }   // a 4th number: the moving wave at that time
      }, v);
      await p.waitForTimeout(400); fs.writeFileSync(name, await p.screenshot());
    };
    await shot(A, '/tmp/same/a_' + i + '.png'); await shot(B, '/tmp/same/b_' + i + '.png'); i++;
  }
  fs.writeFileSync('/tmp/same/views.json', JSON.stringify(views));
  await b.close();
})();
