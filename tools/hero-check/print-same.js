// node print-same.js urlA urlB W H [outDir] : proves the print look is as it was.  (DATA_B="crew=off" で urlB のキャンバスに data-* を足す)
// Both pages get the same seeded Math.random and "reduce motion" (time stands still), so two builds that draw the same scene give the same pixels.
//   a.png  = urlA (the committed build), print look
//   b.png  = urlB (the working tree), print look, never switched
//   c.png  = urlB after pressing 実写 (live)
//   d.png  = urlB after pressing 版画 again (must equal b.png)
const { chromium } = require('playwright-core');
const fs = require('fs');
const HIDE = '.hero-content,.header,.hero-scroll,.hero-shout,.curtain,.progress,.cursor,.hero-look{visibility:hidden!important}.hero::after{display:none!important}';
(async () => {
  const [ua, ub, w, h, out = '/tmp/psame'] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const open = async (url, data) => {
    const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    p.errs = [];
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) p.errs.push(m.text().slice(0, 400)); });
    p.on('pageerror', e => p.errs.push('PAGEERR ' + e.message));
    // Math.random gives the same four numbers over and over. three.js spends four random numbers on the id of every object it makes, and the
    // working tree makes more objects than the committed build, so an ordinary seeded generator would hand the spray dots different numbers
    // in the two builds; with a cycle of four both builds place every random thing (spray dots, gulls) alike.
    await p.addInitScript(() => { const q = [0.137, 0.713, 0.421, 0.886]; let i = 0; Math.random = () => q[i++ & 3]; });
    await p.route('**/cdn.jsdelivr.net/npm/lucide*/**', r => r.fulfill({ body: fs.readFileSync('/home/claude/tools/node_modules/lucide/dist/umd/lucide.min.js'), contentType: 'application/javascript' }));
    // DATA_B="crew=off": urlB のキャンバスに data-crew="off" などを、3Dが動き出す前に書く（乗員を降ろした絵を比べるとき）
    if (data) await p.addInitScript((kv) => {
      document.addEventListener('DOMContentLoaded', () => { const c = document.getElementById('hero3d'); for (const [k, v] of kv) c.dataset[k] = v; });
    }, data);
    await p.goto(url, { waitUntil: 'load' });
    await p.waitForFunction(() => document.querySelector('.hero')?.classList.contains('ready'), null, { timeout: 90000 }).catch(() => p.errs.push('hero never became ready'));
    await p.waitForTimeout(3000);
    return p;
  };
  // the boat settles onto the water a little more with every frame, so wait until two shots in a row are the same picture
  const shot = async (p, name) => {
    const st = await p.addStyleTag({ content: HIDE });
    let prev = null, buf = null, n = 0;
    for (; n < 40; n++) {
      await p.waitForTimeout(1500);
      buf = await p.screenshot();
      if (prev && Buffer.compare(prev, buf) === 0) break;
      prev = buf;
    }
    fs.writeFileSync(`${out}/${name}.png`, buf);
    console.log(name, 'settled after', n, 'shots');
    await st.evaluate(e => e.remove());
  };
  const A = await open(ua); await shot(A, 'a'); await A.close();
  const B = await open(ub, process.env.DATA_B ? process.env.DATA_B.split(',').map(x => x.split('=')) : null); await shot(B, 'b');
  const state = () => process.env.SKIP ? null : B.evaluate(() => ({ live: document.querySelector('.hero').classList.contains('live'), html: document.documentElement.classList.contains('hero-live'), pressed: [...document.querySelectorAll('.hero-look button')].map(x => x.dataset.look + ':' + x.getAttribute('aria-pressed')), hidden: document.querySelector('.hero-look')?.hidden }));
  console.log('before', JSON.stringify(await state()));
  if (process.env.SKIP) { console.log('errors A', JSON.stringify(A.errs.slice(0, 6)), 'errors B', JSON.stringify(B.errs.slice(0, 6))); await b.close(); return; }
  // the buttons are pressed from the page itself, so that the pointer stays where it was (the camera follows the pointer a little)
  const press = (look) => B.evaluate((l) => document.querySelector('.hero-look button[data-look="' + l + '"]').click(), look);
  await press('live'); await B.waitForTimeout(3500);
  console.log('after 実写', JSON.stringify(await state())); await shot(B, 'c');
  await press('print'); await B.waitForTimeout(2500);
  console.log('after 版画', JSON.stringify(await state())); await shot(B, 'd');
  console.log('errors A', JSON.stringify(A.errs.slice(0, 6)), 'errors B', JSON.stringify(B.errs.slice(0, 6)));
  await b.close();
})();
