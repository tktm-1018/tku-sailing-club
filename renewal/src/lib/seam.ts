// 次の区画の色が液体のように盛り上がって前の区画を覆う（SVGの円＋にじみフィルター）。
import { reduced } from './smooth';

const NS = 'http://www.w3.org/2000/svg';
const V = { lumps: 22, bubbles: 26, wave: 22, rise: 240 };

function rng(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSeam(el: HTMLElement, { color, seed, parallax = 0.3 }: { color: string; seed: number; parallax?: number }) {
  const rand = rng(seed);
  const id = `goo-${seed}`;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'seam__svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<defs><filter id="${id}" x="-5%" y="-60%" width="110%" height="220%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceGraphic" stdDeviation="12" result="b"/>
    <feColorMatrix in="b" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -11"/></filter></defs>
    <g filter="url(#${id})" fill="${color}"><rect x="-40"/></g>`;
  el.appendChild(svg);
  const g = svg.querySelector('g')!;
  const rect = svg.querySelector('rect')!;
  const mk = () => { const c = document.createElementNS(NS, 'circle'); g.appendChild(c); return c; };
  const lumps = Array.from({ length: V.lumps }, () => ({ c: mk(), ph: rand() * 6.28, sp: 0.6 + rand() * 0.9, a: 0.5 + rand() }));
  const bubbles = Array.from({ length: V.bubbles }, () => ({ c: mk(), x: rand(), off: rand(), sp: 0.12 + rand() * 0.22, r: 0.4 + rand() * 0.9 }));

  let W = 0, H = 0, vh = 0, raf = 0, on = false;
  const prev = el.previousElementSibling as HTMLElement | null;
  const resize = () => {
    W = el.clientWidth; vh = window.innerHeight; H = Math.round(vh * 0.55);
    svg.setAttribute('width', String(W)); svg.setAttribute('height', String(H));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.style.height = `${H}px`;
    rect.setAttribute('width', String(W + 80));
  };
  const frame = (now: number) => {
    const t = reduced ? 0 : now / 1000;
    const top = el.getBoundingClientRect().top;
    const k = Math.min(1, Math.max(0, (vh - top) / (vh * 1.05)));
    const e = k * k * (3 - 2 * k);
    const act = reduced ? 0 : Math.sin(Math.PI * k);
    const R = (W / (V.lumps - 1)) * 0.85;
    const surface = H - 18 - e * (H - 18);
    rect.setAttribute('y', String(surface + R * 0.5));
    rect.setAttribute('height', String(H - surface + 40));
    lumps.forEach((l, i) => {
      l.c.setAttribute('cx', String((i / (V.lumps - 1)) * W));
      l.c.setAttribute('cy', String(surface + R * 0.55 + Math.sin(t * l.sp + l.ph) * (6 + act * V.wave) * l.a));
      l.c.setAttribute('r', String(R * (0.85 + 0.25 * Math.sin(t * 0.7 + l.ph))));
    });
    bubbles.forEach((b) => {
      const p = (t * b.sp + b.off) % 1;
      b.c.setAttribute('cx', String(b.x * W + Math.sin(t * 1.3 + b.off * 9) * 18));
      b.c.setAttribute('cy', String(surface - p * (40 + act * V.rise) + R * 0.3));
      b.c.setAttribute('r', String(Math.max(0, (8 + 20 * b.r) * (1 - p) * (0.25 + act))));
    });
    if (prev && !reduced) prev.style.transform = `translate3d(0, ${(e * vh * parallax).toFixed(1)}px, 0)`;
    if (on) raf = requestAnimationFrame(frame);
  };
  resize();
  frame(performance.now());
  const ro = new ResizeObserver(resize);
  ro.observe(document.documentElement);
  const io = new IntersectionObserver(([en]) => {
    on = en.isIntersecting;
    cancelAnimationFrame(raf);
    if (on) raf = requestAnimationFrame(frame);
  }, { rootMargin: '100% 0px 100% 0px' });
  io.observe(el);
  return { destroy() { on = false; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); svg.remove(); if (prev) prev.style.transform = ''; } };
}
