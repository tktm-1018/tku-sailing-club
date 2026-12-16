// node wpos.js "yaw,pitch,dist" W H  -> /tmp/dbg/pos_{x,y,z}.png : the static model position (vPs) of the wall's back surface, packed in RGB
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [yaw, pitch, dist] = (process.argv[2] || '88,4,22').split(',').map(Number);
  const W = +(process.argv[3] || 2400), H = +(process.argv[4] || 1500);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  p.on('pageerror', e => console.log('ERR', e.message));
  p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('CONSOLE', m.text().slice(0, 900)); });
  await p.goto('http://localhost:8140/index.html#still=1&nogrid=1&noaa=1');
  await p.waitForFunction('window.__wave && window.__wave.ready', null, { timeout: 30000 });
  await p.waitForTimeout(1200);
  await p.evaluate(([y, pt, d]) => window.__wave.view(y, pt, d || 46, 0), [yaw, pitch, dist]);
  await p.waitForTimeout(500);
  for (const [name, expr] of [['x', 'vPs.x'], ['y', 'vPs.y'], ['z', 'vPs.z'], ['s', 'vS / 64.0 - 32.0'], ['cell', 'CELL'], ['dd', 'dd / 4.0 - 32.0'], ['rr', 'rr / 4.0 - 32.0']]) {
    const url = await p.evaluate((expr) => {
      const { wave, renderer, scene, camera } = window.__wave;
      const m = wave.children[0].material; window.__fs = window.__fs || m.fragmentShader;
      let fsrc = window.__fs.replace('void main() {', 'vec3 pack(float v) { vec3 e = fract(v * vec3(1.0, 255.0, 65025.0)); e.xy -= e.yz / 255.0; return e; }\nvoid main() {');
      const out = expr === 'CELL' ? 'vec3(fract(ci.x / 7.0), fract(ci.y / 7.0), fract(ci.z / 7.0)) * 0.9 + 0.05' : `pack((${expr} + 32.0) / 64.0)`;
      fsrc = fsrc.replace('col = mix(printCol, col, away());', `gl_FragColor = vec4(${out}, 1.0); return;`);
      m.fragmentShader = fsrc; m.needsUpdate = true;
      wave.children.forEach((c, i) => { c.visible = i === 0; });
      scene.background.set('#000000');
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    }, expr);
    fs.writeFileSync(`/tmp/dbg/pos_${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
  }
  await b.close(); console.log('ok');
})();
