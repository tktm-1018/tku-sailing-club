import { useLayoutEffect, useRef } from 'react';
import { mosaic } from '../content';
import { gsap, reduced } from '../lib/smooth';
import Media from './Media';

export default function Mosaic() {
  const root = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      const width = (_i: number, el: HTMLElement) => el.dataset.w ?? '0px';
      if (reduced) { gsap.set('.mo__pill', { width }); return; }
      gsap.utils.toArray<HTMLElement>('.mo__line').forEach((line) => {
        const st = { trigger: line, start: 'top 92%', end: 'top 45%', scrub: 0.8 };
        gsap.fromTo(line.querySelectorAll('.mo__word'), { yPercent: 100, opacity: 0 }, { yPercent: 0, opacity: 1, stagger: 0.12, ease: 'power3.out', scrollTrigger: st });
        gsap.fromTo(line.querySelectorAll('.mo__pill'), { width: 0, rotate: -8 }, { width, rotate: 0, ease: 'power3.inOut', scrollTrigger: st });
      });
      gsap.fromTo('.mo__feat', { y: 30, opacity: 0 }, { y: 0, opacity: 1, duration: 1, ease: 'expo.out', stagger: 0.08, scrollTrigger: { trigger: '.mo__feats', start: 'top 85%' } });
    }, root);
    return () => ctx.revert();
  }, []);

  return (
    <section className="mo band" id="yacht" ref={root} aria-label="ヨットの魅力">
      <div className="mo__lines" aria-hidden="true">
        {mosaic.lines.map((line, li) => (
          <div className="mo__line" key={li}>
            {line.map((item, i) => typeof item === 'string'
              ? <span className="mo__mask" key={i}><span className="mo__word">{item}</span></span>
              : <span className="mo__pill" key={i} data-w={['1.6em', '1.15em', '1.6em', '1.6em'][li]}><Media media={item} eager /></span>)}
          </div>
        ))}
      </div>
      <div className="mo__feats">
        {mosaic.features.map((f) => (
          <div className="mo__feat" key={f.title}><h3>{f.title}</h3><p>{f.text}</p></div>
        ))}
      </div>
    </section>
  );
}
