import type { Metadata } from 'next';
import { ContactForm } from '@/components/site/contact-form';
import { Visit } from '@/components/home/visit';
import { Process } from '@/components/home/process';
import { ShopReel } from '@/components/site/shop-reel';
import { getBusiness } from '@/lib/api';

export const metadata: Metadata = {
  title: 'El taller',
  description: 'Martino Gráfica: taller de diseño, impresión y colocación en Boulevard Silvio Gesell 1136, Villa Gesell. Dirección, horarios, WhatsApp y contacto.',
  alternates: { canonical: '/contacto' },
};

export default async function ContactPage() {
  const { info } = await getBusiness();
  const stats = info?.stats;
  return (
    <>
      {/* Encabezado propio: el texto a la izquierda y los videos del taller a la derecha */}
      <header className="container-x pb-10 pt-[calc(var(--header-h)+env(safe-area-inset-top)+1.75rem)] lg:pb-16 lg:pt-[calc(var(--header-h)+3.5rem)]">
        {/* En el celular: título, videos y datos; en la compu: título y datos a la izquierda, videos a la derecha */}
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-x-12 lg:gap-y-0">
          <div className="min-w-0 lg:col-start-1 lg:row-start-1 lg:self-end">
            <h1 className="display t-lg">El taller</h1>
            {info?.description && <p className="lede mt-5 max-w-3xl text-white/75">{info.description}</p>}
          </div>
          <ShopReel className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:pb-8" />
          <div className="min-w-0 lg:col-start-1 lg:row-start-2 lg:self-start">
            {(info?.owner || stats) && (
              <dl className="mt-2 grid grid-cols-2 lg:mt-10 gap-x-6 gap-y-6 border-t border-white/12 pt-6 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
                {info?.owner && (
                  <div className="col-span-2 sm:col-span-1">
                    <dt className="text-sm text-smoke">A cargo</dt>
                    <dd className="mt-1 font-bold">{info.owner}</dd>
                  </div>
                )}
                {stats?.since && (
                  <div>
                    <dt className="text-sm text-smoke">Publicando trabajos desde</dt>
                    <dd className="tabular display mt-1 text-3xl">{stats.since}</dd>
                  </div>
                )}
                {stats?.posts && (
                  <div>
                    <dt className="text-sm text-smoke">Publicaciones en Instagram</dt>
                    <dd className="tabular display mt-1 text-3xl">{stats.posts.toLocaleString('es-AR')}</dd>
                  </div>
                )}
                {stats?.followers && (
                  <div>
                    <dt className="text-sm text-smoke">Seguidores</dt>
                    <dd className="tabular display mt-1 text-3xl">{stats.followers.toLocaleString('es-AR')}</dd>
                  </div>
                )}
              </dl>
            )}
            {info?.credentials && <p className="mt-6 max-w-2xl text-smoke">{info.credentials}</p>}
          </div>
        </div>
      </header>

      <Visit id="horarios" />

      <section id="escribinos" className="liner scroll-mt-20 py-16 lg:py-24" style={{ ['--cm' as string]: '22px' }} aria-labelledby="contacto-title">
        <div className="container-x grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
          <div>
            <h2 id="contacto-title" className="display t-md">
              Escribinos
            </h2>
            <p className="lede mt-4 text-slate">Para una consulta rápida. Si ya sabés qué necesitás, usá el cotizador: llega con la medida y los archivos.</p>
          </div>
          <ContactForm />
        </div>
      </section>

      <Process />
    </>
  );
}
