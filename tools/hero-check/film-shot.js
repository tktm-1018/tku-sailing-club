// node film-shot.js url out.png W H [waitSeconds] [scrollFraction] : the hero with the video background (?hero=video), as a screenshot plus the video's state.
// env REDUCE=1 (reduced motion), DSF, TEXT=0 hides the page text, SAVEDATA=1 pretends the data-saver setting is on,
//     MOBILE=1 (touch + mobile viewport), FULL=1 (no clip to the first screen), SEEK=seconds (pause the video at that time of the loop)
// scrollFraction: how far through the pinned hero to scroll (0..1), applied after the wait.
// Uses the real Chrome (H.264). Prints one JSON line: ready, video state, the film box, console errors.
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, out, w, h, wait = '4', scroll = ''] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=document-user-activation-required'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DSF || 1), reducedMotion: process.env.REDUCE ? 'reduce' : 'no-preference', isMobile: !!process.env.MOBILE, hasTouch: !!process.env.MOBILE });
  const p = await ctx.newPage();
  const errs = [], reqs = [];
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text().slice(0, 400)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('request', r => { const u = r.url(); if (/hero3d|hero-video|dinghy|\.mp4/.test(u)) reqs.push(u.replace(/^https?:\/\/[^/]+\//, '')); });
  if (process.env.SAVEDATA) await p.addInitScript(() => { Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true }); });
  await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
  await p.goto(url, { waitUntil: 'load' });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { ready = await p.evaluate(() => !!document.querySelector('.hero')?.classList.contains('ready')); if (!ready) await p.waitForTimeout(100); }
  await p.waitForTimeout(+wait * 1000);
  if (scroll !== '') {
    await p.evaluate((f) => { const hero = document.querySelector('.hero'); const span = hero.offsetHeight * 1.3; window.scrollTo(0, span * f); }, +scroll);
    await p.waitForTimeout(1500);
  }
  if (process.env.SEEK !== undefined) { // stop the video at this time (seconds into the loop) so a given moment can be looked at
    // (the file is re-read into memory first: a plain local server cannot serve part of a file, and then the browser cannot jump within it)
    await p.evaluate(async (t) => {
      const v = document.querySelector('.hero-film video'); if (!v) return;
      v.pause(); v.loop = false;
      v.src = URL.createObjectURL(await (await fetch(v.currentSrc)).blob());
      await new Promise((done) => { v.addEventListener('loadeddata', done, { once: true }); v.load(); });
      await new Promise((done) => { v.addEventListener('seeked', () => requestAnimationFrame(() => requestAnimationFrame(done)), { once: true }); v.currentTime = t; });
    }, +process.env.SEEK);
    await p.waitForTimeout(300);
  }
  if (process.env.TEXT === '0') await p.addStyleTag({ content: '.hero-content,.header,.hero-scroll,.hero-shout,.curtain,.progress,.cursor,.float-cta{visibility:hidden!important}.hero::after{display:none!important}' });
  const state = await p.evaluate(() => {
    const hero = document.querySelector('.hero'), box = document.querySelector('.hero-film'), v = box && box.querySelector('video');
    const r = (e) => { if (!e) return null; const q = e.getBoundingClientRect(); return [Math.round(q.left), Math.round(q.top), Math.round(q.width), Math.round(q.height)]; };
    return {
      mode: document.documentElement.className, heroReady: hero.classList.contains('ready'), hero: r(hero), film: r(box),
      video: v && { src: v.currentSrc.replace(/^https?:\/\/[^/]+\//, ''), readyState: v.readyState, paused: v.paused, t: +v.currentTime.toFixed(2), dur: v.duration, size: [v.videoWidth, v.videoHeight], muted: v.muted, loop: v.loop, err: v.error && v.error.message },
      canvasShown: getComputedStyle(document.getElementById('hero3d')).display, look: !document.querySelector('.hero-look').hidden,
      zoom: hero.style.getPropertyValue('--film-zoom'), scrollY: Math.round(scrollY),
    };
  });
  await p.screenshot({ path: out, fullPage: false });
  await b.close();
  console.log(JSON.stringify({ ready, ...state, reqs: [...new Set(reqs)], errs: errs.slice(0, 6) }));
})();
