'use client';

import { useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import { SHOP_CLIPS, type ShopClip } from '@/lib/shop-media';

/** Reproduce sólo mientras se ve (y nunca si la persona pidió menos movimiento) */
function Clip({ clip, className }: { clip: ShopClip; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    const video = ref.current;
    if (!video || reduce) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void video.play().catch(() => {});
        else video.pause();
      },
      { threshold: 0.35 },
    );
    io.observe(video);
    return () => io.disconnect();
  }, [reduce]);

  return (
    <figure className={cn('relative aspect-[9/16] shrink-0 snap-start overflow-hidden rounded-lg bg-graphite ring-1 ring-white/12', className)}>
      <video ref={ref} className="absolute inset-0 size-full object-cover" poster={clip.poster} muted loop playsInline preload="none" aria-label={clip.alt}>
        <source src={clip.src} type="video/mp4" />
      </video>
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/70 to-transparent" />
      <figcaption className="absolute bottom-3 left-3 rounded-full bg-black/55 px-2.5 py-1 text-xs font-bold text-white backdrop-blur-sm">{clip.label}</figcaption>
    </figure>
  );
}

/** Tira de videos del taller: en el celular se desliza de costado; en la compu, las tres escalonadas */
export function ShopReel({ className }: { className?: string }) {
  return (
    <div className={cn('-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:overflow-visible lg:px-0 lg:pb-0', className)}>
      {SHOP_CLIPS.map((clip, i) => (
        <Clip key={clip.src} clip={clip} className={cn('w-[42vw] max-w-[13rem] lg:w-[10.5rem] xl:w-[12.5rem]', i === 1 && 'lg:translate-y-8', i === 2 && 'lg:-translate-y-4')} />
      ))}
    </div>
  );
}
