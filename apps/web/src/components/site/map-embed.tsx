'use client';

import { MapPin } from 'lucide-react';
import { useState } from 'react';

/**
 * Mapa de Google que se carga cuando la persona lo pide (no pesa al abrir la página).
 * Con `photo`, antes de abrir el mapa se ve el frente del local, para reconocerlo al llegar.
 */
export function MapEmbed({ lat, lng, label, photo }: { lat?: number; lng?: number; label: string; photo?: { src: string; alt: string } }) {
  const [show, setShow] = useState(false);
  const q = lat && lng ? `${lat},${lng}` : encodeURIComponent(label);
  return (
    <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-liner text-ink lg:aspect-auto lg:h-full lg:min-h-[24rem]">
      {show ? (
        <iframe title={`Mapa: ${label}`} src={`https://www.google.com/maps?q=${q}&z=16&output=embed`} className="absolute inset-0 size-full border-0" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
      ) : photo ? (
        <button type="button" onClick={() => setShow(true)} className="group absolute inset-0 text-left">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo.src} alt={photo.alt} className="absolute inset-0 size-full object-cover object-[50%_48%] transition-transform duration-700 group-hover:scale-[1.03]" loading="lazy" decoding="async" />
          <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
          <span className="absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-3 p-4 text-white sm:p-5">
            <span className="min-w-0">
              <span className="block text-xs font-bold uppercase tracking-wider text-lime">Así nos encontrás</span>
              <span className="mt-1 block text-base font-bold sm:text-lg">{label}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-lime px-4 py-2 text-sm font-bold text-ink transition-transform group-hover:scale-105">
              <MapPin className="size-4" /> Ver el mapa
            </span>
          </span>
        </button>
      ) : (
        <button type="button" onClick={() => setShow(true)} className="liner group absolute inset-0 flex flex-col items-center justify-center gap-3" style={{ ['--cm' as string]: '18px' }}>
          <span className="relative grid size-16 place-items-center rounded-full bg-ink text-lime transition-transform group-hover:scale-105">
            <span className="absolute -inset-2 rounded-full border-2 border-dashed border-cut/70 motion-safe:animate-[spin_9s_linear_infinite]" />
            <MapPin className="relative size-7" />
          </span>
          <span className="text-lg font-bold">Ver el mapa</span>
          <span className="text-sm text-slate">{label}</span>
        </button>
      )}
    </div>
  );
}
