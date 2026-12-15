// ページ全体の動き（Lenis：なめらかスクロール ／ GSAP ScrollTrigger・SplitText：スクロール連動アニメ）
// ビルド: npx esbuild src/motion.js --bundle --minify --format=esm --outfile=js/motion.min.js
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger, SplitText);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function initMotion({ onHeroProgress = () => {} } = {}) {
  const mm = gsap.matchMedia();

  // 「動きを減らす」設定の人には、アニメーションなしで全部を表示する
  mm.add('(prefers-reduced-motion: reduce)', () => {
    document.documentElement.classList.add('motion-off');
  });

  mm.add('(prefers-reduced-motion: no-preference)', () => {
    document.documentElement.classList.add('motion-on');

    // ---- Lenis（慣性のあるなめらかなスクロール）とGSAPを同期 ----
    const lenis = new Lenis({ duration: 1.15, easing: (t) => 1 - Math.pow(1 - t, 4), autoRaf: false });
    lenis.on('scroll', ScrollTrigger.update);
    const raf = (time) => lenis.raf(time * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);
    // ページ内リンクもLenisでスクロール
    $$('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
      const target = a.getAttribute('href');
      if (target.length < 2 || !$(target)) return;
      e.preventDefault();
      lenis.scrollTo(target, { offset: -70, duration: 1.6 });
    }));

    // ---- 1. 幕開け：藍の幕が上がり、タイトルが一文字ずつせり上がる ----
    const intro = gsap.timeline({ defaults: { ease: 'expo.out' } });
    intro.to('.curtain', { yPercent: -100, duration: 1.3, ease: 'expo.inOut' })
      .from('.hero', { scale: 1.08, duration: 1.8 }, '<0.15');
    SplitText.create('.hero-title', {
      type: 'words,chars,lines', mask: 'lines', autoSplit: true,
      onSplit: (self) => gsap.from(self.chars, { yPercent: 115, rotate: 6, duration: 1.2, ease: 'expo.out', stagger: 0.035, delay: 0.75 }),
    });
    intro.from(['.hero-badge', '.hero-univ', '.hero-catch', '.hero-desc', '.hero .hero-buttons > *', '.hero-scroll'], {
      y: 30, autoAlpha: 0, duration: 1, stagger: 0.08,
    }, 1.2);

    // ---- 2. トップ画面を固定し、スクロールで3Dのカメラが艇の真横まで寄る ----
    const heroTl = gsap.timeline({
      scrollTrigger: {
        trigger: '.hero', start: 'top top', end: '+=130%', pin: true, scrub: 1,
        onUpdate: (st) => onHeroProgress(st.progress),
      },
    });
    heroTl.to('.hero-content', { yPercent: -18, autoAlpha: 0, ease: 'power2.in', duration: 0.35 }, 0)
      .to('.hero-scroll', { autoAlpha: 0, duration: 0.2 }, 0)
      .fromTo('.hero-shout', { autoAlpha: 0, scale: 1.25 }, { autoAlpha: 1, scale: 1, ease: 'power3.out', duration: 0.3 }, 0.45)
      .to('.hero-shout', { autoAlpha: 0, yPercent: -30, duration: 0.15 }, 0.88);

    // ---- 3. 帯の流れる文字：スクロールの速さと向きに反応 ----
    const marquee = gsap.to('.marquee-track', { xPercent: -50, repeat: -1, ease: 'none', duration: 38 });
    let dir = 1;
    lenis.on('scroll', ({ velocity }) => {
      if (velocity) dir = Math.sign(velocity);
      gsap.to(marquee, { timeScale: dir * (1 + Math.min(Math.abs(velocity) * 0.25, 6)), duration: 0.3, overwrite: true });
    });

    // ---- 4. 見出し：題箋が上から開き、英字が一文字ずつ現れる ----
    $$('.sec-head').forEach((head) => {
      gsap.from($('.sec-ja', head), { clipPath: 'inset(0 0 100% 0)', duration: 1.1, ease: 'expo.inOut', scrollTrigger: { trigger: head, start: 'top 82%' } });
      SplitText.create($('.sec-en', head), {
        type: 'words,chars,lines', mask: 'lines', autoSplit: true,
        onSplit: (self) => gsap.from(self.chars, { yPercent: 110, duration: 1, ease: 'expo.out', stagger: 0.03, delay: 0.25, scrollTrigger: { trigger: head, start: 'top 82%' } }),
      });
    });

    // ---- 5. 本文：行ごとにマスクからせり上がる ----
    $$('.about-text h3, .about-text p, .cta h2, .cta p:not(.cta-big)').forEach((el) => {
      SplitText.create(el, {
        type: 'lines', mask: 'lines', autoSplit: true,
        onSplit: (self) => gsap.from(self.lines, {
          yPercent: 100, duration: 1.1, ease: 'expo.out', stagger: 0.08,
          scrollTrigger: { trigger: el, start: 'top 88%' },
        }),
      });
    });

    // ---- 6. 画像エフェクト：写真が小さな窓から画面いっぱいに広がる ----
    gsap.fromTo('.about-photo', { clipPath: 'inset(18% 22% 18% 22%)' }, {
      clipPath: 'inset(0% 0% 0% 0%)', ease: 'none',
      scrollTrigger: { trigger: '.about-photo', start: 'top 90%', end: 'center 45%', scrub: 1 },
    });
    gsap.fromTo('.about-photo img', { scale: 1.45, yPercent: -8 }, {
      scale: 1, yPercent: 8, ease: 'none',
      scrollTrigger: { trigger: '.about-photo', start: 'top bottom', end: 'bottom top', scrub: 1 },
    });

    // ---- 7. 数字の帯・カード・声：時間差で立ち上がる ----
    gsap.from('.stat', { y: 60, autoAlpha: 0, duration: 1, ease: 'expo.out', stagger: 0.1, scrollTrigger: { trigger: '.stats', start: 'top 85%' } });
    gsap.from('.feature', { y: 120, rotate: (i) => [-4, 2, 5][i % 3], autoAlpha: 0, duration: 1.3, ease: 'expo.out', stagger: 0.12, scrollTrigger: { trigger: '.features', start: 'top 85%' } });
    gsap.from('.voice', { y: 100, autoAlpha: 0, duration: 1.2, ease: 'expo.out', stagger: 0.12, scrollTrigger: { trigger: '.voices', start: 'top 85%' } });

    // ---- 8. 年間スケジュール：墨の線がスクロールに合わせて引かれ、点が順に灯る ----
    const tlLine = gsap.timeline({ scrollTrigger: { trigger: '.timeline', start: 'top 80%', end: 'bottom 55%', scrub: 1 } });
    tlLine.from('.timeline', { '--draw': 0, ease: 'none' })
      .from('.tl-item', { y: 40, autoAlpha: 0, stagger: 0.1, ease: 'power2.out' }, 0);

    // ---- 9. FAQ ----
    gsap.from('.faq-list', { y: 80, rotate: -1.5, autoAlpha: 0, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: '.faq-list', start: 'top 85%' } });

    // ---- 11. 締め：大きな題箋が迫ってくる ----
    gsap.fromTo('.cta-big', { scale: 0.55, rotate: -4 }, {
      scale: 1, rotate: 0, ease: 'none',
      scrollTrigger: { trigger: '.cta', start: 'top bottom', end: 'center center', scrub: 1 },
    });
    gsap.to('.cta', { backgroundPositionY: '-160px', ease: 'none', scrollTrigger: { trigger: '.cta', start: 'top bottom', end: 'bottom top', scrub: true } });

    return () => { gsap.ticker.remove(raf); lenis.destroy(); };
  });

  // ---- 10. ギャラリー：PCでは画面を固定して横に流れる（スマホは指で横スクロール） ----
  mm.add('(prefers-reduced-motion: no-preference) and (min-width: 861px)', () => {
    const strip = $('.gallery-strip');
    document.documentElement.classList.add('gallery-pinned');
    const dist = () => strip.scrollWidth - innerWidth;
    gsap.to(strip, {
      x: () => -dist(), ease: 'none',
      scrollTrigger: { trigger: '#gallery', start: 'top top', end: () => '+=' + dist(), pin: true, scrub: 1, invalidateOnRefresh: true },
    });
    $$('.gallery-strip img').forEach((img) => {
      img.loading = 'eager';
      gsap.fromTo(img, { xPercent: -8, scale: 1.25 }, {
        xPercent: 8, ease: 'none',
        scrollTrigger: { trigger: '#gallery', start: 'top top', end: () => '+=' + dist(), scrub: 1, invalidateOnRefresh: true },
      });
    });
    return () => document.documentElement.classList.remove('gallery-pinned');
  });

  // ---- ボタンが指先に吸い寄せられる（マウスのある端末だけ） ----
  mm.add('(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)', () => {
    const off = [];
    $$('.btn, .gallery-nav button').forEach((b) => {
      const xTo = gsap.quickTo(b, 'x', { duration: 0.5, ease: 'power3' });
      const yTo = gsap.quickTo(b, 'y', { duration: 0.5, ease: 'power3' });
      const move = (e) => { const r = b.getBoundingClientRect(); xTo((e.clientX - r.left - r.width / 2) * 0.25); yTo((e.clientY - r.top - r.height / 2) * 0.35); };
      const leave = () => { xTo(0); yTo(0); };
      b.addEventListener('pointermove', move); b.addEventListener('pointerleave', leave);
      off.push(() => { b.removeEventListener('pointermove', move); b.removeEventListener('pointerleave', leave); });
    });
    return () => off.forEach((f) => f());
  });

  // 写真やフォントの読み込みで高さが変わったら位置を計算し直す
  addEventListener('load', () => ScrollTrigger.refresh());
  document.fonts && document.fonts.ready.then(() => ScrollTrigger.refresh());
}
