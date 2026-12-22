// node hstep.js url outSheet.png W H "t1,t2,..." [cols] [hash] : hero frames at exact animation times (seconds after the 3D first appears).
// The page's requestAnimationFrame is driven by hand in 50 ms steps, so every frame is deterministic whatever the rendering speed.
// env TEXT=1 keeps the page text, CLIP=x,y,w,h crops, DSF, REDUCE=1 (reduced motion), LOOK=print|live (print: never switches by itself)
// Then tile the frames with wfx.py (tools/wave3d/check). Times must ascend. The page's own timers (white flash, text animations) still run on the real clock.
// In the hero the great wave strikes at about t = 2.0, 6.1, 10.2 ... (wave time = t + 4)
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, out, w, h, ts, cols = '3', hash = ''] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DSF || 1), reducedMotion: process.env.REDUCE ? 'reduce' : 'no-preference' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.text().slice(0, 600)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.addInitScript(() => {
    let q = [], id = 0, now = 1000;
    window.requestAnimationFrame = (cb) => { q.push([++id, cb]); return id; };
    window.cancelAnimationFrame = (i) => { q = q.filter((e) => e[0] !== i); };
    window.__tick = (ms) => { now += ms; const run = q; q = []; for (const [, cb] of run) { try { cb(now); } catch (e) { console.error('tick', e.message); } } return now; };
  });
  // LOOK=print: stays in the print look (no automatic switch). LOOK=live: live look from the start. Written to the canvas before the 3D starts
  if (process.env.LOOK) await p.addInitScript((look) => {
    document.addEventListener('DOMContentLoaded', () => {
      const c = document.getElementById('hero3d');
      if (look === 'live') c.dataset.look = 'live'; else c.dataset.auto = 'off';
    });
  }, process.env.LOOK);
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  await p.goto(url + (hash ? '#' + hash : ''), { waitUntil: 'load' });
  let ready = false;
  for (let i = 0; i < 600 && !ready; i++) {
    ready = await p.evaluate(() => { window.__tick(16); return !!document.querySelector('.hero')?.classList.contains('ready'); });
    if (!ready) await p.waitForTimeout(100);
  }
  if (!ready) errs.push('hero never became ready');
  if (!process.env.TEXT) await p.addStyleTag({ content: '.hero-content,.header,.hero-scroll,.hero-shout,.curtain,.progress,.cursor{visibility:hidden!important}.hero::after{display:none!important}' });
  const clip = process.env.CLIP ? (([x, y, width, height]) => ({ x, y, width, height }))(process.env.CLIP.split(',').map(Number)) : undefined;
  const times = ts.split(',').map(Number), shots = [];
  let t = 0;                                   // the frame that set "ready" is animation time 0
  for (const target of times) {
    while (t < target - 1e-6) { const d = Math.min(50, Math.round((target - t) * 1000)); await p.evaluate((ms) => { window.__tick(ms); }, d); t += d / 1000; }
    await p.waitForTimeout(60);
    shots.push((await p.screenshot({ clip })).toString('base64'));
  }
  await b.close();
  fs.writeFileSync('/tmp/_wfx.json', JSON.stringify({ shots, times, cols: +cols, out }));
  console.log('frames', shots.length, 'errors', JSON.stringify(errs.slice(0, 5)));
})();
