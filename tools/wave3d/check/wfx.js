// node wfx.js outSheet.png "yaw,pitch,dist" W H "t1,t2,..." [cols] [hash]  -> one sheet: the moving wave at fixed times (time = value passed to update)
// env CLIP=x,y,w,h crops each frame; env DSF. Serve the staged viewer on 8140 first (wserve.sh does it for one command), then run wfx.py to tile the frames.
// The great wave strikes every 4.1 s (BEAT in src/wave3d.js): at wave time 1.9, 6.0, 10.1 ... The water bands appear from about 0.1 s before to 1.3 s after
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const out = process.argv[2];
  const [yaw, pitch, dist] = (process.argv[3] || '0,0,46').split(',').map(Number);
  const W = +(process.argv[4] || 1200), H = +(process.argv[5] || 740), times = (process.argv[6] || '5.5,5.9,6.0,6.2').split(',').map(Number);
  const cols = +(process.argv[7] || 3), hash = process.argv[8] || 'nogrid=1';
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1) });
  const errs = [];
  p.on('pageerror', e => errs.push('ERR ' + e.message));
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text().slice(0, 900)); });
  await p.goto('http://127.0.0.1:8140/index.html#t=' + times[0] + '&' + hash);
  await p.waitForFunction('window.__wave && window.__wave.ready', null, { timeout: 30000 });
  await p.addStyleTag({ content: '.bar,.hint{display:none}' });
  await p.waitForTimeout(1200);
  await p.evaluate(([y, pt, d]) => window.__wave.view(y, pt, d || 46, 0), [yaw, pitch, dist]);
  const clip = process.env.CLIP ? (([x, y, width, height]) => ({ x, y, width, height }))(process.env.CLIP.split(',').map(Number)) : undefined;
  const shots = [];
  for (const t of times) {
    await p.evaluate((x) => window.__wave.setT(x), t);
    await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
    shots.push((await p.screenshot({ clip })).toString('base64'));
  }
  await b.close();
  fs.writeFileSync('/tmp/_wfx.json', JSON.stringify({ shots, times, cols, out }));
  console.log('frames', shots.length, 'errors', JSON.stringify(errs.slice(0, 4)));
})();
