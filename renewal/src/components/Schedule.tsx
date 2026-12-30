import { useLayoutEffect, useRef, useState } from 'react';
import { schedule } from '../content';
import { gsap, ScrollTrigger, reduced } from '../lib/smooth';

export default function Schedule() {
  const root = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const first = useRef(true);
  const [active, setActive] = useState('all');
  const kind = schedule.tabs.find((t) => t.id === active)?.kind;
  const rows = schedule.rows.filter((r) => !kind || r.kind === kind);

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      ScrollTrigger.create({ trigger: root.current, start: 'top 60px', end: 'bottom 60px', toggleClass: { targets: document.body, className: 'on-accent' } });
      if (reduced) return;
      gsap.fromTo(root.current, { clipPath: 'inset(0% 26% 0% 26% round 50vh)' },
        { clipPath: 'inset(0% 0% 0% 0% round 0vh)', ease: 'none', scrollTrigger: { trigger: root.current, start: 'top bottom', end: 'top 10%', scrub: true } });
      gsap.fromTo('.ss__big', { yPercent: 100 }, { yPercent: 0, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: '.ss__title', start: 'top 85%' } });
      gsap.fromTo('.ss__title .scribble', { clipPath: 'inset(-20% 100% -20% 0)' }, { clipPath: 'inset(-20% 0% -20% 0)', duration: 1, delay: 0.4, ease: 'power2.inOut', scrollTrigger: { trigger: '.ss__title', start: 'top 85%' } });
    }, root);
    return () => ctx.revert();
  }, []);

  useLayoutEffect(() => {
    // 行数が変わるとページの高さも変わるので、下の区画の位置を測り直す。
    if (first.current) first.current = false;
    else ScrollTrigger.refresh();
    if (reduced) return;
    const ctx = gsap.context(() => {
      const scrollTrigger = { trigger: list.current, start: 'top 85%' };
      gsap.fromTo('.ss__row', { y: 50, opacity: 0 }, { y: 0, opacity: 1, duration: 0.9, ease: 'expo.out', stagger: 0.06, scrollTrigger });
      gsap.fromTo('.ss__fill', { scaleX: 0 }, { scaleX: 1, duration: 1.2, ease: 'expo.out', delay: 0.2, stagger: 0.06, scrollTrigger });
    }, list);
    return () => ctx.revert();
  }, [active]);

  return (
    <section className="ss band" id="schedule" ref={root}>
      <div className="ss__head">
        <h2 className="ss__title">
          <span className="ss__mask" aria-hidden="true"><span className="ss__big">{schedule.title}</span></span>
          <span className="scribble scribble--light">{schedule.scribble}</span>
        </h2>
        <div className="ss__tabs" role="group" aria-label="予定の絞り込み">
          {schedule.tabs.map((t) => (
            <button key={t.id} aria-pressed={t.id === active} className={`ss__tab${t.id === active ? ' is-on' : ''}`} onClick={() => setActive(t.id)}>{t.label}</button>
          ))}
        </div>
      </div>
      <ul className="ss__list" ref={list} key={active}>
        {rows.map((r) => (
          <li className="ss__row" key={r.name}>
            <span className="ss__date">{r.date}</span>
            <span className="ss__session">{r.name}</span>
            <span className="ss__note">{r.note}</span>
            <span className="ss__track" aria-hidden="true"><span className="ss__fill" style={{ left: `${(r.from / 12) * 100}%`, width: `${(r.span / 12) * 100}%` }} /></span>
          </li>
        ))}
      </ul>
      <p className="ss__axis" aria-hidden="true"><span>4月</span><span>3月</span></p>
    </section>
  );
}
