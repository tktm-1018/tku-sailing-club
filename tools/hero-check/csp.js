// node csp.js url out W H : the staged preview under a content security policy like the artifact viewer's (own files, inline code, the
// listed CDNs and Google Fonts only; no blob:/data: fetches, no other hosts). Motion on: waits for the automatic switch to the live look
// and reports console errors, CSP violations and failed requests.
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const [url, out, w, h] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, isMobile: +w < 700, hasTouch: +w < 700 });
  const p = await ctx.newPage();
  const errs = [], failed = [];
  p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.text().slice(0, 300)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  p.on('requestfailed', r => failed.push(r.url().slice(0, 120) + ' ' + (r.failure() || {}).errorText));
  await p.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + (e.blockedURI || '').slice(0, 80))); });
  const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com; connect-src 'self'; frame-src 'none'; object-src 'none'";
  await p.route('**/*', async (r) => {
    const u = r.request().url();
    if (/cdn\.jsdelivr\.net\/npm\/lucide/.test(u)) return r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' });
    if (!u.startsWith('http://127.0.0.1')) return r.continue();
    const res = await r.fetch().catch(() => null); if (!res) return r.abort();
    const hd = res.headers(); if ((hd['content-type'] || '').includes('html')) hd['content-security-policy'] = CSP;
    r.fulfill({ response: res, headers: hd });
  });
  await p.goto(url, { waitUntil: 'load' });
  const ready = await p.waitForFunction(() => document.querySelector('.hero')?.classList.contains('ready'), null, { timeout: 90000 }).then(() => true).catch(() => false);
  const live = await p.waitForFunction(() => document.querySelector('.hero').classList.contains('live'), null, { timeout: 60000 }).then(() => true).catch(() => false);
  await p.waitForTimeout(+(process.env.SETTLE || 6000));
  await p.screenshot({ path: out });
  const st = await p.evaluate(() => ({ title: document.title, look: document.querySelector('.hero').classList.contains('live') ? 'live' : 'print', toggleShown: !document.querySelector('.hero-look').hidden, csp: window.__csp, imgsBroken: [...document.images].filter(i => i.complete && !i.naturalWidth).length }));
  console.log('ready', ready, 'switched to live', live, JSON.stringify(st));
  console.log('console errors:', JSON.stringify(errs.slice(0, 8)));
  console.log('failed requests (local only matter):', JSON.stringify(failed.filter(f => f.startsWith('http://127.0.0.1')).slice(0, 8)), 'other hosts failed:', failed.filter(f => !f.startsWith('http://127.0.0.1')).length);
  await b.close();
})();
