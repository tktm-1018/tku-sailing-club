import { useEffect, useRef, useState } from 'react';
import { scrollState, scrollToHash, reduced } from '../lib/smooth';
import Mark from './Mark';

// 470級の全長 4.70m に見立てた、ページの現在地。
const BOAT = 4.7;

export default function Rail() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dist = useRef<HTMLSpanElement>(null);
  const [time, setTime] = useState(clock);

  useEffect(() => {
    const id = setInterval(() => setTime(clock()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const c = canvas.current!;
    const ctx = c.getContext('2d')!;
    let raf = 0, w = 0, h = 0, energy = 0, phase = 0, last = 0;
    const history: number[] = new Array(64).fill(0);
    const size = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width; h = r.height;
      c.width = w * dpr; c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(c);
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (!w) return;
      if (energy < 0.05 && Math.abs(scrollState.velocity) < 0.5 && now - last < 33) return;
      last = now;
      const v = Math.min(Math.abs(scrollState.velocity) / 40, 1);
      energy += (v - energy) * 0.12;
      phase += 0.05 + energy * 0.4;
      const idle = reduced ? 0.15 : 0.18 + Math.sin(phase * 0.7) * 0.06;
      history.unshift(Math.max(idle, energy) * (reduced ? 1 : 0.55 + Math.random() * 0.45));
      history.length = 64;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#061c42';
      const step = h / history.length, mid = w / 2;
      history.forEach((a, i) => {
        const len = Math.max(1, a * (w * 0.42));
        ctx.globalAlpha = 1 - i / history.length;
        ctx.fillRect(mid - len, i * step, len * 2, Math.max(1, step * 0.5));
      });
      ctx.globalAlpha = 1;
      if (dist.current) dist.current.textContent = `${(scrollState.progress * BOAT).toFixed(2)} m`;
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  return (
    <aside className="rail" aria-label="ページの現在地">
      <div className="rail__top">
        <span className="rail__v">{time}</span>
        <span className="rail__v rail__v--strong">Enoshima 35.30°N</span>
      </div>
      <span className="rail__v rail__depth" ref={dist}>0.00 m</span>
      <canvas className="rail__wave" ref={canvas} aria-hidden="true" />
      <button className="rail__buoy" onClick={() => scrollToHash('#top')} aria-label="ページの先頭へ戻る"><Mark /></button>
    </aside>
  );
}

// 見る人の場所によらず日本時間で出す。
function clock(): string {
  return new Date().toLocaleTimeString('ja-JP', { timeZone: 'Asia/Tokyo', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
