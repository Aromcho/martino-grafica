import type { ParsedWebhook } from '../whatsapp.types';

export type WebhookHeaders = Record<string, string | string[] | undefined>;

/**
 * Lo que cambia entre un proveedor de WhatsApp y otro: cómo firma sus avisos y qué forma tiene el JSON.
 * El resto del módulo (guardar, analizar, armar pedidos) no sabe de qué proveedor vino el mensaje.
 */
export interface WhatsappProvider {
  readonly name: string;
  /** true si tiene sus credenciales cargadas en el .env */
  readonly configured: boolean;
  /** Comprueba la firma del aviso contra el cuerpo tal cual llegó */
  verifySignature(rawBody: Buffer, headers: WebhookHeaders): boolean;
  /** Alta del webhook: devuelve el texto a responder, o null si el pedido no es válido */
  verifyChallenge(query: Record<string, unknown>): string | null;
  parse(body: unknown): ParsedWebhook;
  /** Baja un adjunto (audio, foto) guardado en mediaId. null si este proveedor no lo permite o falló. */
  downloadMedia?(mediaId: string): Promise<DownloadedMedia | null>;
}

export interface DownloadedMedia {
  data: Buffer;
  mime: string;
}

export const WHATSAPP_PROVIDER = Symbol('WHATSAPP_PROVIDER');
