/** Videos reales del taller (verticales, sin sonido, 540×960), en public/media/taller */
export const SHOP_CLIPS = [
  { src: '/media/taller/taller.mp4', poster: '/media/taller/taller.webp', label: 'El taller', alt: 'Recorrido por el local de Martino Gráfica: la pared con el logo, el mostrador y la impresora' },
  { src: '/media/taller/diseno.mp4', poster: '/media/taller/diseno.webp', label: 'Diseño', alt: 'El logo de Martino Gráfica en la pared y un diseño en preparación en la computadora' },
  { src: '/media/taller/pantalla.mp4', poster: '/media/taller/pantalla.webp', label: 'En la compu', alt: 'Un cartel en preparación en la pantalla del taller' },
] as const;

export type ShopClip = (typeof SHOP_CLIPS)[number];
