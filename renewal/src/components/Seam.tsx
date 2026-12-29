import { useEffect, useRef } from 'react';
import { createSeam } from '../lib/seam';

// 区画のあいだに置く高さ0の目印。color は次の区画の背景と同じ色にする。
export default function Seam({ color, seed }: { color: string; seed: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const s = createSeam(ref.current!, { color, seed });
    return () => s.destroy();
  }, [color, seed]);
  return <div className="seam" ref={ref} aria-hidden="true" />;
}
