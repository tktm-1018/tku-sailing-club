// Renders the model from the canonical viewpoint for a pixel-by-pixel comparison with the print.
//   node wverify.js out.png '{"ident":1,"hide":[],"noaa":false,"scale":1}'   (ident 0: back faces keep their own colours even from the front)
// scale 1: one screen pixel per print pixel. scale N: N*N samples per print pixel, rendered as N*N tiles (out_i_j.png).
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const out = process.argv[2] || '/tmp/wv_exact.png';
  const o = Object.assign({ ident: null, hide: [], noaa: false, scale: 1, exp: '', exact: true, move: 0 }, JSON.parse(process.argv[3] || '{}'));
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1200, height: 700 }, deviceScaleFactor: 1 });
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('http://localhost:8140/index.html#still=1&nogrid=1' + (o.noaa ? '&noaa=1' : ''));
  await p.waitForFunction('window.__wave && window.__wave.ready', null, { timeout: 30000 });
  await p.waitForTimeout(1500);
  await p.evaluate((o) => {
    const { wave, camera, renderer, scene, controls } = window.__wave;
    const m = wave.userData.meta, [W, H] = m.size, C = wave.userData.uniforms.uCanon.value;
    wave.userData.exact(o.exact); wave.userData.uniforms.uMove.value = o.move;
    if (o.ident !== null) wave.userData.uniforms.uIdent.value = o.ident;
    scene.background.set('#ff00ff');
    wave.children.forEach((mesh, i) => { mesh.visible = !o.hide.includes(i); });
    controls.enabled = false; controls.update = () => {};
    renderer.setPixelRatio(1); renderer.setSize(W, H, false);
    camera.position.copy(C); camera.rotation.set(0, 0, 0); camera.updateMatrixWorld(true);
    window.__tile = (i, j, N) => {
      const PPU = m.ppu, n = 1, f = 400, D = C.z;
      const x0 = i * W / N, x1 = (i + 1) * W / N, y0 = j * H / N, y1 = (j + 1) * H / N;
      const l = ((x0 - W / 2) / PPU - C.x) * n / D, r = ((x1 - W / 2) / PPU - C.x) * n / D;
      const t = ((m.baseY - y0) / PPU - C.y) * n / D, bt = ((m.baseY - y1) / PPU - C.y) * n / D;
      camera.projectionMatrix.makePerspective(l, r, t, bt, n, f);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    };
  }, o);
  await p.waitForTimeout(1200);
  const N = o.scale;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const url = await p.evaluate(([i, j, N]) => window.__tile(i, j, N), [i, j, N]);
    fs.writeFileSync(N === 1 ? out : out.replace(/\.png$/, `_${i}_${j}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
  await b.close(); console.log('saved', N === 1 ? out : `${N * N} tiles`);
})();
