// node film-loop.js url [seconds, default 13] : does the hero's video keep playing past its end (the loop)?
// Samples the video once a second and prints one JSON line: the times seen, whether it ever stopped, whether the browser can jump within the file.
// Uses the real Chrome (H.264).
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, secs = '13'] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=document-user-activation-required'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errs = [];
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForFunction(() => { const v = document.querySelector('.hero-film video'); return v && v.readyState >= 2 && !v.paused; }, null, { timeout: 20000 }).catch(() => {});
  const seen = [];
  for (let i = 0; i < +secs; i++) {
    seen.push(await p.evaluate(() => { const v = document.querySelector('.hero-film video'); return v ? [+v.currentTime.toFixed(2), v.paused ? 'paused' : 'playing', v.ended ? 'ended' : '', v.readyState] : null; }));
    await p.waitForTimeout(1000);
  }
  const info = await p.evaluate(() => { const v = document.querySelector('.hero-film video'); if (!v) return null; const s = v.seekable; return { dur: +v.duration.toFixed(3), src: v.currentSrc.replace(/^https?:\/\/[^/]+\//, '').slice(0, 60), seekable: s.length ? [s.start(0), +s.end(s.length - 1).toFixed(2)] : [], size: [v.videoWidth, v.videoHeight], err: v.error && v.error.message }; });
  await b.close();
  const times = seen.filter(Boolean).map(s => s[0]);
  const wrapped = times.some((t, i) => i > 0 && t < times[i - 1]);
  console.log(JSON.stringify({ wrapped, stopped: seen.some(s => !s || s[1] !== 'playing' || s[2]), times, ...info, errs: errs.slice(0, 4) }));
})();
