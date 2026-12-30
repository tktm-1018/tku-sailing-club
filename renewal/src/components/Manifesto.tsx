import { useLayoutEffect, useRef } from 'react';
import { manifesto } from '../content';
import { gsap, reduced } from '../lib/smooth';
import { Phrases } from '../lib/text';
import Media from './Media';

// 写真の落ちる場所: 中心からのずれ（vw / vh）、角度、幅、縦横比
const LAND = [
  { x: -17, y: -6, r: -9, w: 1, ar: '4 / 5' },
  { x: 14, y: 4, r: 7, w: 0.9, ar: '3 / 4' },
  { x: -4, y: 9, r: -3, w: 1.1, ar: '1 / 1' },
  { x: 22, y: -10, r: 12, w: 0.8, ar: '4 / 5' },
  { x: -24, y: 12, r: 5, w: 0.85, ar: '3 / 4' },
  { x: 3, y: -4, r: -13, w: 1, ar: '5 / 4' },
];

export default function Manifesto() {
  const root = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      const color = (_i: number, el: Element) => (el.classList.contains('is-accent') ? '#2b8cf0' : '#061c42');
      const cards = gsap.utils.toArray<HTMLElement>('.mf__card');
      const vw = () => (window.innerWidth / 100) * (window.innerWidth < 700 ? 0.55 : 1);
      const vh = () => window.innerHeight / 100;
      if (reduced) {
        gsap.set('.mf__text .w', { color });
        cards.forEach((c, i) => gsap.set(c, { xPercent: -50, yPercent: -50, x: LAND[i].x * vw(), y: LAND[i].y * vh(), rotate: LAND[i].r }));
        return;
      }
      gsap.fromTo('.mf__text .w', { color: '#ccd6e3' }, {
        color, stagger: 0.1, ease: 'none',
        scrollTrigger: { trigger: '.mf__text', start: 'top 80%', end: 'bottom 45%', scrub: 0.6 },
      });
      // 飛んでくる途中で初めて描かれないよう、先に読み解いておく。
      root.current!.querySelectorAll<HTMLImageElement>('.mf__card img').forEach((im) => { im.decode?.().catch(() => {}); });
      cards.forEach((c, i) => gsap.set(c, { xPercent: -50, yPercent: -50, x: () => LAND[i].x * vw(), y: () => window.innerHeight, rotate: LAND[i].r * 3, force3D: true }));
      const tl = gsap.timeline({
        defaults: { ease: 'power3.out', force3D: true },
        scrollTrigger: { trigger: '.mf__stage', start: 'top top', end: () => `+=${cards.length * 0.6 * window.innerHeight}`, pin: true, scrub: 0.8, invalidateOnRefresh: true },
      });
      cards.forEach((c, i) => {
        const l = LAND[i];
        tl.fromTo(c, { y: () => window.innerHeight * 1.1, x: () => l.x * 0.4 * vw(), rotate: l.r * 3 - (i % 2 ? 20 : -20) },
          { y: () => l.y * vh(), x: () => l.x * vw(), rotate: l.r, duration: 1 }, i * 0.75);
        if (i > 0) tl.to(cards.slice(0, i).map((x) => x.querySelector('.mf__shade')), { opacity: (k: number) => Math.min(i - k, 4) * 0.06, duration: 1, ease: 'none' }, i * 0.75);
      });
      tl.to('.mf__big', { scale: 0.88, opacity: 0.5, duration: cards.length * 0.75, ease: 'none' }, 0);
    }, root);
    return () => ctx.revert();
  }, []);

  return (
    <section className="mf" id="about" ref={root} aria-label="部の紹介">
      <div className="band mf__intro">
        <p className="mf__text"><Phrases text={manifesto.text} /></p>
      </div>
      <div className="mf__stage">
        <p className="mf__big" aria-hidden="true">{manifesto.pileTitle.map((l) => <span key={l}>{l}</span>)}</p>
        {manifesto.photos.map((p, i) => (
          <figure className="mf__card" key={p.src} style={{ width: `calc(clamp(180px, 22vw, 360px) * ${LAND[i].w})`, aspectRatio: LAND[i].ar, zIndex: i + 1 }}>
            <Media media={p} eager />
            <span className="mf__shade" aria-hidden="true" />
          </figure>
        ))}
      </div>
    </section>
  );
}
