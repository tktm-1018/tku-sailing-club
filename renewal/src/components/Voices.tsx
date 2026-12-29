import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { voices } from '../content';
import { gsap, reduced } from '../lib/smooth';
import Media from './Media';

export default function Voices() {
  const root = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLSpanElement>(null);
  const [idx, setIdx] = useState(1);
  const people = voices.people;

  useLayoutEffect(() => {
    if (reduced) return;
    const ctx = gsap.context(() => {
      gsap.fromTo('.rg__big', { yPercent: 100 }, { yPercent: 0, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: root.current, start: 'top 75%' } });
      gsap.fromTo('.rg__in', { x: 200, opacity: 0 }, { x: 0, opacity: 1, duration: 1.4, ease: 'expo.out', stagger: 0.07, scrollTrigger: { trigger: '.rg__track', start: 'top 85%' } });
    }, root);
    return () => ctx.revert();
  }, []);

  const centre = (i: number) => {
    const el = track.current!;
    const c = el.children[i] as HTMLElement;
    return c.offsetLeft + c.offsetWidth / 2 - el.clientWidth / 2;
  };

  useEffect(() => {
    const el = track.current!;
    let raf = 0;
    const update = () => {
      const mid = el.getBoundingClientRect().left + el.clientWidth / 2;
      let best = 0, bestD = Infinity;
      [...el.children].forEach((child, i) => {
        const card = child as HTMLElement;
        const r = card.getBoundingClientRect();
        const d = (r.left + r.width / 2 - mid) / r.width;
        card.style.setProperty('--k', Math.min(Math.abs(d), 1.6).toFixed(3));
        card.style.setProperty('--d', Math.max(-1.6, Math.min(1.6, d)).toFixed(3));
        if (Math.abs(d) < bestD) { bestD = Math.abs(d); best = i; }
      });
      setIdx(best);
    };
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); };
    // 3人なので真ん中から始め、左右にも写真が見えるようにする。
    el.scrollTo({ left: centre(1), behavior: 'instant' });
    update();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { el.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(raf); };
  }, []);

  const goTo = (i: number) => {
    const n = Math.max(0, Math.min(people.length - 1, i));
    track.current!.scrollTo({ left: centre(n), behavior: reduced ? 'auto' : 'smooth' });
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const el = track.current!;
    const startX = e.clientX, start = el.scrollLeft;
    el.classList.add('is-drag');
    const move = (ev: globalThis.PointerEvent) => { el.scrollLeft = start - (ev.clientX - startX); };
    const up = (ev: globalThis.PointerEvent) => {
      el.classList.remove('is-drag');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const dx = ev.clientX - startX;
      if (Math.abs(dx) > 3) goTo(idx + (dx < -40 ? 1 : dx > 40 ? -1 : 0));
      else {
        // 動かさずに離したときは、押した写真を中央へ。
        const hit = [...el.children].findIndex((c) => { const r = c.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right; });
        if (hit >= 0) goTo(hit);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); goTo(idx + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(idx - 1); }
  };

  const follow = useRef<{ x: (v: number) => void; y: (v: number) => void } | null>(null);
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    follow.current ??= { x: gsap.quickTo(cursor.current, 'x', { duration: 0.5, ease: 'expo.out' }), y: gsap.quickTo(cursor.current, 'y', { duration: 0.5, ease: 'expo.out' }) };
    const r = e.currentTarget.getBoundingClientRect();
    follow.current.x(e.clientX - r.left);
    follow.current.y(e.clientY - r.top);
  };

  const p = people[idx];
  return (
    <section className="rg band" id="voices" ref={root}>
      <div className="rg__head">
        <h2 className="rg__title">
          <span className="rg__mask" aria-hidden="true"><span className="rg__big">{voices.title}</span></span>
          <span className="scribble">{voices.scribble}</span>
        </h2>
        <p className="rg__intro">{voices.intro}</p>
      </div>
      <div className="rg__stage" onPointerMove={onMove}>
        <div className="rg__track" ref={track} tabIndex={0} role="group" onKeyDown={onKey} onPointerDown={onDown} aria-label="部員の声。左右の矢印キーで切り替え">
          {people.map((m, i) => (
            <figure className="rg__card" key={m.name} aria-current={i === idx}><div className="rg__in"><Media media={m.media} eager /></div></figure>
          ))}
        </div>
        <span className="rg__cursor" ref={cursor} aria-hidden="true">Drag</span>
      </div>
      <div className="rg__foot">
        <div className="rg__who" key={p.name} aria-live="polite">
          <span className="rg__name">{p.name}</span>
          <span className="rg__info">{p.info}</span>
          <p className="rg__quote">{p.quote}</p>
        </div>
        <div className="rg__ctrl">
          <span className="rg__photo">{voices.note}</span>
          <button className="rg__arrow" onClick={() => goTo(idx - 1)} aria-label="前の部員" disabled={idx === 0}><svg viewBox="0 0 24 24"><path d="M15 5 L8 12 L15 19" /></svg></button>
          <button className="rg__arrow" onClick={() => goTo(idx + 1)} aria-label="次の部員" disabled={idx === people.length - 1}><svg viewBox="0 0 24 24"><path d="M9 5 L16 12 L9 19" /></svg></button>
        </div>
      </div>
    </section>
  );
}
