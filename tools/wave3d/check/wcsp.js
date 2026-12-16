// The viewer under a strict content security policy (same-origin files only): must load, draw and run the check.
const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('console', m => { if (/error|warn/.test(m.type()) && !/GPU stall/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  const reqs = new Set();
  await p.route('**/*', async r => {
    reqs.add(new URL(r.request().url()).pathname);
    const res = await r.fetch().catch(() => null); if (!res) return r.abort();
    const h = res.headers(); if ((h['content-type'] || '').includes('html')) h['content-security-policy'] = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https:; img-src 'self' data:; font-src 'self' https:";
    r.fulfill({ response: res, headers: h });
  });
  await p.goto('http://localhost:8140/index.html');
  await p.waitForFunction(() => window.__wave && window.__wave.ready, null, { timeout: 30000 });
  await p.waitForTimeout(1500); await p.click('#test');
  await p.waitForFunction(() => window.__wave.check, null, { timeout: 60000 });
  console.log('check', JSON.stringify(await p.evaluate(() => window.__wave.check)));
  console.log('requests', [...reqs].sort().join(' '));
  console.log('messages', JSON.stringify(errs.slice(0, 6)));
  await b.close();
})();
