import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { contact, site } from '../content';
import { gsap, scrollState, reduced } from '../lib/smooth';
import Mark from './Mark';

export default function Contact() {
  const root = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (reduced) return;
    const ctx = gsap.context(() => {
      gsap.fromTo('.ct__in', { yPercent: 110, rotate: 4 }, { yPercent: 0, rotate: 0, duration: 1.3, ease: 'expo.out', stagger: 0.1, scrollTrigger: { trigger: '.ct__q', start: 'top 80%' } });
      const st = { trigger: '.ct__quote', start: 'top bottom', end: 'top top', scrub: true };
      const panel = document.querySelector('.ff');
      if (panel) gsap.fromTo(panel, { '--lift': 0 }, { '--lift': 1, ease: 'none', scrollTrigger: st });
      gsap.fromTo('.ct__lift', { yPercent: -45 }, { yPercent: 0, ease: 'none', scrollTrigger: st });
      gsap.fromTo('.ct__wave path', { strokeDashoffset: 1000 }, { strokeDashoffset: 0, duration: 1.6, ease: 'power2.inOut', scrollTrigger: { trigger: '.ct__mail', start: 'top 90%' } });
    }, root);
    return () => ctx.revert();
  }, []);

  return (
    <footer className="ct" ref={root}>
      <div className="ct__quote band">
        <div className="ct__lift">
          <p className="ct__q">{contact.quote.map((l) => <span className="ct__mask" key={l}><span className="ct__in">{l}</span></span>)}</p>
        </div>
      </div>
      <div className="ct__main band" id="contact">
        <h2 className="ct__say">
          まずは体験乗船。
          <a className="ct__mail" href={site.instagram} target="_blank" rel="noopener">
            {contact.handle}
            <svg className="ct__wave" viewBox="0 0 600 24" preserveAspectRatio="none" aria-hidden="true">
              <path pathLength="1000" strokeDasharray="1000" d="M2 12 Q 27 2 52 12 T 102 12 T 152 12 T 202 12 T 252 12 T 302 12 T 352 12 T 402 12 T 452 12 T 502 12 T 552 12 T 598 12" />
            </svg>
          </a>
        </h2>
        <p className="ct__lead">{contact.lead}</p>
        <div className="ct__btns">
          <a className="pill pill--accent" href={site.instagram} target="_blank" rel="noopener">InstagramのDMで申し込む</a>
          <a className="pill" href={site.x} target="_blank" rel="noopener">Xを見る</a>
        </div>
        <FootGrid />
      </div>
      <Strip strip={strip} />
      <Legal />
    </footer>
  );
}

export function FootGrid() {
  return (
    <div className="ct__grid">
      {contact.blocks.map((b) => (
        <div className="ct__block" key={b.label}><span className="ct__label">{b.label}</span>{b.lines.map((l) => <span key={l}>{l}</span>)}</div>
      ))}
      <div className="ct__block">
        <span className="ct__label">関連リンク</span>
        {contact.related.map((l) => <a key={l.href} href={l.href} target="_blank" rel="noopener">{l.label}</a>)}
      </div>
      <ul className="ct__social">
        <li><a href="diary.html">部員日記</a></li>
        <li><a href={site.instagram} target="_blank" rel="noopener">Instagram</a></li>
        <li><a href={site.x} target="_blank" rel="noopener">X</a></li>
      </ul>
    </div>
  );
}

function Strip({ strip }: { strip: RefObject<HTMLDivElement | null> }) {
  useEffect(() => {
    if (reduced) return;
    const el = strip.current!;
    let x = 0, raf = 0, on = false;
    const loop = () => {
      if (!on) return;
      const half = el.scrollWidth / 2;
      x -= (0.6 + Math.min(Math.abs(scrollState.velocity) * 0.25, 14)) * (scrollState.direction || 1);
      if (x <= -half) x += half;
      if (x > 0) x -= half;
      el.style.transform = `translate3d(${x}px,0,0)`;
      raf = requestAnimationFrame(loop);
    };
    const io = new IntersectionObserver(([en]) => { on = en.isIntersecting; cancelAnimationFrame(raf); if (on) raf = requestAnimationFrame(loop); });
    io.observe(el.parentElement!);
    return () => { on = false; cancelAnimationFrame(raf); io.disconnect(); };
  }, [strip]);
  return (
    <div className="ct__strip" aria-hidden="true">
      <div className="ct__track" ref={strip}>{Array.from({ length: 12 }, (_, i) => <span key={i}>{contact.marquee}<Mark /></span>)}</div>
    </div>
  );
}

export function Legal() {
  return <div className="ct__legal band"><span>{contact.legal}</span><span>Tokyo Keizai University Sailing Team</span></div>;
}
