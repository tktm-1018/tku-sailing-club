import { useLayoutEffect, useRef } from 'react';
import { club } from '../content';
import { gsap, reduced, ScrollTrigger } from '../lib/smooth';
import Media from './Media';

export default function Club() {
  const root = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (reduced) return;
    const ctx = gsap.context(() => {
      gsap.fromTo('.cl__in', { yPercent: 105 }, { yPercent: 0, duration: 1.2, ease: 'expo.out', stagger: 0.1, scrollTrigger: { trigger: '.cl__h', start: 'top 85%' } });
      gsap.utils.toArray<HTMLElement>('.cl__list').forEach((list) => {
        gsap.fromTo(list.querySelectorAll('.cl__item'), { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 1, ease: 'expo.out', stagger: 0.05, scrollTrigger: { trigger: list, start: 'top 85%' } });
      });
    }, root);
    return () => ctx.revert();
  }, []);

  return (
    <section className="cl band" id="access" ref={root}>
      <h2 className="cl__h">
        {club.headline.map((l, i) => <span className="cl__mask" key={l}><span className={`cl__in${i ? ' is-accent' : ''}`}>{l}</span></span>)}
      </h2>
      <div className="cl__grid">
        <aside className="cl__aside">
          <Media media={club.aside.media} className="cl__img" />
          <p className="cl__p">{club.aside.text}</p>
        </aside>
        <div className="cl__lists">
          {club.lists.map((l) => (
            <div className="cl__list" key={l.label}>
              <h3 className="cl__label">{l.label}</h3>
              <ul>{l.items.map((it) => <li className="cl__item" key={it}>{it}</li>)}</ul>
              <p className="cl__note">{l.note}{l.link && <> <a href={l.link.href} target="_blank" rel="noopener">{l.link.label}</a></>}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="fq" id="faq">
        <h2 className="fq__title">よくある質問</h2>
        <div className="fq__list">
          {club.faq.map((f, i) => (
            <details key={f.q} open={i === 0} onToggle={() => ScrollTrigger.refresh()}>
              <summary>{f.q}<i aria-hidden="true" /></summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
