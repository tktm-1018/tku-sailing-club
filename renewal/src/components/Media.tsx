import type { MediaItem } from '../content';

export default function Media({ media, className = '', eager = false }: { media: MediaItem; className?: string; eager?: boolean }) {
  return (
    <img className={`media ${className}`} src={media.src} alt={media.alt} loading={eager ? 'eager' : 'lazy'} decoding="async"
      draggable="false" style={{ objectPosition: media.pos }} />
  );
}
