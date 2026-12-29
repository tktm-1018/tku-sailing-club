import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { site } from '../content';
import { gsap, scrollState, scrollToHash, reduced, onScroll } from '../lib/smooth';
import Mark from './Mark';

/** home: トップページかどうか。ほかのページでは #schedule などを index.html#schedule に直す。 */
export default function Header({ home = false }: { home?: boolean }) {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const overlay = useRef<HTMLDivElement>(null);
  const to = (href: string) => (href.startsWith('#') && !home ? `index.html${href}` : href);

  useEffect(() => onScroll((e) => setHidden(e.scroll > window.innerHeight * 0.6 && e.direction > 0)), []);

  useEffect(() => {
    if (open) scrollState.lenis?.stop();
    else scrollState.lenis?.start();
    const el = overlay.current!;
    const shut = 'circle(0% at calc(100% - 60px) 40px)', full = 'circle(150% at calc(100% - 60px) 40px)';
    if (open) {
      gsap.killTweensOf(el);
      gsap.set(el, { visibility: 'visible' });
      gsap.fromTo(el, { clipPath: shut }, { clipPath: full, duration: reduced ? 0 : 0.9, ease: 'expo.inOut' });
      gsap.fromTo(el.querySelectorAll('.menu__link'), { yPercent: 110 }, { yPercent: 0, duration: reduced ? 0 : 0.9, ease: 'expo.out', stagger: 0.06, delay: reduced ? 0 : 0.35 });
    } else {
      gsap.to(el, { clipPath: shut, duration: reduced ? 0 : 0.7, ease: 'expo.inOut', onComplete: () => { gsap.set(el, { visibility: 'hidden' }); } });
    }
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (e: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (!home || !href.startsWith('#')) return;
    e.preventDefault();
    setOpen(false);
    setTimeout(() => scrollToHash(href), open ? 350 : 0);
  };

  return (
    <>
      <header className="hdr">
        <a href={to('#top')} className={`hdr__mark${hidden && !open ? ' is-hidden' : ''}`} onClick={(e) => go(e, '#top')} aria-label={`${site.name} トップへ`}>
          <Mark />
          <span>{site.wordmark[0]}<br />{site.wordmark[1]}</span>
        </a>
        <div className="hdr__right">
          <a className="pill pill--accent" href={to(site.cta.href)} onClick={(e) => go(e, site.cta.href)}>{site.cta.label}</a>
          <button className={`pill pill--menu${open ? ' is-open' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="menu">
            <span className="pill__dots" aria-hidden="true"><i /><i /></span>
            {open ? '閉じる' : 'メニュー'}
          </button>
        </div>
      </header>
      <div className="menu" id="menu" ref={overlay} aria-hidden={!open} data-lenis-prevent>
        <nav className="menu__nav">
          {site.nav.map((n) => (
            <a key={n.href} href={to(n.href)} className="menu__row" onClick={(e) => go(e, n.href)} tabIndex={open ? 0 : -1}>
              <span className="menu__link">{n.label}</span>
            </a>
          ))}
        </nav>
        <div className="menu__foot">
          <span>{site.name}</span>
          <span><a href={site.instagram} target="_blank" rel="noopener" tabIndex={open ? 0 : -1}>Instagram</a>　<a href={site.x} target="_blank" rel="noopener" tabIndex={open ? 0 : -1}>X</a></span>
        </div>
      </div>
    </>
  );
}
