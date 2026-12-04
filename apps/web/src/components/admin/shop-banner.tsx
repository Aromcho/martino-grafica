'use client';

import { useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SHOP_CLIPS } from '@/lib/shop-media';

/**
 * Encabezado oscuro del panel con los videos del taller de fondo (pasan uno detrás del otro, en cámara lenta).
 * Sólo se reproduce mientras se ve; con "menos movimiento" queda la foto quieta.
 */
export function ShopBanner({ title, text, actions }: { title: string; text?: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLVideoElement>(null);
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  const clip = SHOP_CLIPS[i];

  useEffect(() => {
    const video = ref.current;
    if (!video || reduce) return;
    video.playbackRate = 0.75;
    const play = () => void video.play().catch(() => {});
    const io = new IntersectionObserver(([e]) => (e.isIntersecting && !document.hidden ? play() : video.pause()), { threshold: 0.2 });
    const onVisibility = () => (document.hidden ? video.pause() : play());
    io.observe(video);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reduce, i]);

  return (
    <section className="relative mb-6 overflow-hidden rounded-md bg-ink text-white lg:mb-8">
      <video
        key={clip.src}
        ref={ref}
        className="absolute inset-y-0 right-0 h-full w-full object-cover opacity-60 sm:w-3/5 lg:w-1/2"
        poster={clip.poster}
        muted
        playsInline
        autoPlay={!reduce}
        preload="metadata"
        aria-hidden="true"
        onEnded={() => setI((n) => (n + 1) % SHOP_CLIPS.length)}
      >
        <source src={clip.src} type="video/mp4" />
      </video>
      <span aria-hidden="true" className="absolute inset-0 bg-ink/65 sm:bg-transparent sm:bg-gradient-to-r sm:from-ink sm:from-40% sm:via-ink/80 sm:to-ink/10" />
      <div className="relative flex flex-wrap items-end justify-between gap-4 p-5 sm:p-6 lg:min-h-[11rem] lg:p-8">
        <div className="min-w-0">
          <h1 className="display text-[1.85rem] leading-[0.95] lg:text-[2.4rem]">{title}</h1>
          {text && <p className="mt-2 max-w-xl text-white/75">{text}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </section>
  );
}
