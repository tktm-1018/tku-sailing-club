import { useEffect, useRef } from 'react';

/** 写真を大きく見る。at が null なら閉じている。 */
export default function Lightbox({ srcs, at, onMove, onClose }: { srcs: string[]; at: number | null; onMove: (i: number) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (at !== null && !d.open) d.showModal();
    if (at === null && d.open) d.close();
  }, [at]);
  const step = (n: number) => at !== null && onMove((at + n + srcs.length) % srcs.length);
  return (
    <dialog className="lb" ref={ref} onClose={onClose} aria-label="写真" data-lenis-prevent
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); }}>
      {at !== null && <img src={srcs[at]} alt={`写真 ${at + 1}`} />}
      <div className="lb__bar">
        {srcs.length > 1 && <button className="pill" onClick={() => step(-1)}>前へ</button>}
        {srcs.length > 1 && <button className="pill" onClick={() => step(1)}>次へ</button>}
        <button className="pill pill--accent" onClick={onClose}>閉じる</button>
      </div>
    </dialog>
  );
}
