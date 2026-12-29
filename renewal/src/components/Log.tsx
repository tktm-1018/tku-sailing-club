import { useLayoutEffect, useRef, useState } from 'react';
import { log } from '../content';
import { gsap, onAnchor, reduced } from '../lib/smooth';
import Lightbox from './Lightbox';

const full = log.photos.map((n) => `img/${n}.webp`);

export default function Log() {
  const root = useRef<HTMLElement>(null);
  const [at, setAt] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (reduced) return;
    const ctx = gsap.context(() => {
      gsap.fromTo('.ff__big', { yPercent: 100 }, { yPercent: 0, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: root.current, start: 'top 80%' } });
      gsap.fromTo('.ff__item', { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.8, ease: 'expo.out', stagger: 0.02, scrollTrigger: { trigger: '.ff__grid', start: 'top 85%' } });
    }, root);
    return () => ctx.revert();
  }, []);

  return (
    <section className="ff band" id="gallery" ref={root}>
      <h2 className="ff__title">
        <span className="ff__mask" aria-hidden="true"><span className="ff__big">{log.title}</span></span>
        <span className="scribble">{log.scribble}</span>
      </h2>
      <ol className="ff__grid">
        {log.photos.map((n, i) => (
          <li className="ff__item" key={n}>
            <button onClick={() => setAt(i)} aria-label={`写真 ${i + 1} を大きく見る`}><img src={`img/${n}-s.webp`} alt="" loading="lazy" width="480" height="270" /></button>
          </li>
        ))}
        <li className="ff__item is-you"><a href="#contact" onClick={onAnchor}>{log.last}</a></li>
      </ol>
      <Lightbox srcs={full} at={at} onMove={setAt} onClose={() => setAt(null)} />
    </section>
  );
}
