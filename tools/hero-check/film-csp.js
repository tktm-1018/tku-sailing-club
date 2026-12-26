// node film-csp.js url out.png W H : the staged video preview under a content security policy like the artifact viewer's (own files, inline
// code, the listed CDNs and Google Fonts only; no other hosts). Reports whether the video plays, CSP violations, console errors, failed requests.
// env MEDIA_SELF=0 : media may come only from data: and blob: (proves the "read the whole file, then play" fallback)
//     NORANGE=1    : the server ignores Range requests for the video (answers 200 with the whole file)
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, out, w, h] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=document-user-activation-required'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, isMobile: +w < 700, hasTouch: +w < 700 });
  const p = await ctx.newPage();
  const errs = [], failed = [], media = [];
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text().slice(0, 300)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('requestfailed', r => failed.push(r.url().slice(0, 120) + ' ' + (r.failure() || {}).errorText));
  p.on('request', r => { if (/\.mp4|^blob:/.test(r.url())) media.push(r.resourceType() + ' ' + r.url().replace(/^https?:\/\/[^/]+\//, '').slice(0, 60)); });
  await p.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + (e.blockedURI || '').slice(0, 80))); });
  const mediaSrc = process.env.MEDIA_SELF === '0' ? "data: blob:" : "'self' data: blob:";
  const CSP = `default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com; img-src 'self' data: blob:; media-src ${mediaSrc}; font-src https://fonts.gstatic.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com data:; connect-src 'self'; worker-src 'self' blob:`;
  await p.route('**/*', async (r) => {
    const u = r.request().url();
    if (/cdn\.jsdelivr\.net\/npm\/lucide/.test(u)) return r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' });
    if (!u.startsWith('http://127.0.0.1')) return r.continue();
    const res = await r.fetch().catch(() => null); if (!res) return r.abort();
    const hd = res.headers(); if ((hd['content-type'] || '').includes('html')) hd['content-security-policy'] = CSP;
    r.fulfill({ response: res, headers: hd });
  });
  await p.goto(url, { waitUntil: 'load' });
  const ready = await p.waitForFunction(() => document.querySelector('.hero')?.classList.contains('ready'), null, { timeout: 30000 }).then(() => true).catch(() => false);
  await p.waitForTimeout(+(process.env.SETTLE || 6000));
  await p.screenshot({ path: out });
  const st = await p.evaluate(() => {
    const v = document.querySelector('.hero-film video');
    return { title: document.title, mode: document.documentElement.className, csp: window.__csp, imgsBroken: [...document.images].filter(i => i.complete && !i.naturalWidth).length,
      video: v && { src: v.currentSrc.replace(/^https?:\/\/[^/]+\//, '').slice(0, 50), readyState: v.readyState, paused: v.paused, t: +v.currentTime.toFixed(2), size: [v.videoWidth, v.videoHeight], err: v.error && v.error.code },
      scripts: [...document.scripts].map(s => s.src).filter(Boolean).map(s => s.replace(/^https?:\/\/[^/]+\//, '').slice(0, 50)), loaded: performance.getEntriesByType('resource').map(e => e.name.replace(/^https?:\/\/[^/]+\//, '')).filter(n => /hero3d|models\//.test(n)) };
  });
  console.log('ready', ready, JSON.stringify(st));
  console.log('media requests:', JSON.stringify(media.slice(0, 8)));
  console.log('console errors:', JSON.stringify(errs.slice(0, 8)));
  console.log('failed requests (local only matter):', JSON.stringify(failed.filter(f => f.startsWith('http://127.0.0.1')).slice(0, 8)), 'other hosts failed:', failed.filter(f => !f.startsWith('http://127.0.0.1')).length);
  await b.close();
})();
