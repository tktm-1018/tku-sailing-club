import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { MouseEvent } from 'react';

gsap.registerPlugin(ScrollTrigger);
// スマホのURLバーの出入りで固定位置を計算し直さない。
ScrollTrigger.config({ ignoreMobileResize: true });

export const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const scrollState: { velocity: number; progress: number; direction: number; lenis: Lenis | null } = {
  velocity: 0, progress: 0, direction: 1, lenis: null,
};
type ScrollListener = (e: Lenis) => void;
const listeners = new Set<ScrollListener>();
export function onScroll(fn: ScrollListener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function initSmooth(): () => void {
  const lenis = new Lenis({ lerp: 0.09, smoothWheel: !reduced, wheelMultiplier: 1 });
  scrollState.lenis = lenis;
  lenis.on('scroll', (e: Lenis) => {
    scrollState.velocity = e.velocity;
    scrollState.progress = e.progress || 0;
    scrollState.direction = e.direction || scrollState.direction;
    ScrollTrigger.update();
    listeners.forEach((fn) => fn(e));
  });
  const tick = (t: number) => lenis.raf(t * 1000);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);
  return () => { gsap.ticker.remove(tick); lenis.destroy(); scrollState.lenis = null; };
}

export function scrollToHash(href: string): void {
  const el = href === '#top' ? document.body : document.getElementById(href.slice(1));
  if (!el) return;
  if (scrollState.lenis) scrollState.lenis.scrollTo(href === '#top' ? 0 : el, reduced ? { immediate: true } : { duration: 1.6 });
  else el.scrollIntoView();
}

export function onAnchor(e: MouseEvent<HTMLAnchorElement>): void {
  const href = e.currentTarget.getAttribute('href');
  if (href?.startsWith('#')) { e.preventDefault(); scrollToHash(href); }
}

export { gsap, ScrollTrigger };
