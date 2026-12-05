/** Tipos de mensaje que se guardan. El resto (reacciones, stickers, ubicación, contactos) se descarta: no sirve para armar pedidos. */
export const STORED_TYPES = ['text', 'audio', 'image', 'video', 'document'] as const;
export type StoredType = (typeof STORED_TYPES)[number];

/** Un mensaje ya normalizado, venga del proveedor que venga */
export interface IncomingMessage {
  wamid: string;
  /** IN: lo escribió el cliente · OUT: lo mandó el taller */
  direction: 'IN' | 'OUT';
  /** true si el taller lo mandó desde la app del celular (eco) */
  fromApp: boolean;
  /** Número de la otra persona (no el del taller), sólo dígitos */
  phone: string;
  contactName?: string;
  type: StoredType;
  /** Texto, o epígrafe de una foto o archivo */
  text?: string;
  mediaId?: string;
  mediaMime?: string;
  contextWamid?: string;
  sentAt: Date;
}

export interface ParsedWebhook {
  messages: IncomingMessage[];
  /** Mensajes que el taller editó desde la app: se actualiza el texto guardado */
  edits: { wamid: string; text: string }[];
  /** Mensajes que el taller borró "para todos": también se borran acá */
  revoked: string[];
  /** Avisos que no se guardan (estados de entrega, tipos que no sirven, etc.) */
  ignored: number;
}

/** Ajustes del módulo (tabla settings, clave "whatsapp") */
export interface WhatsappSettings {
  /** Apagado: los avisos se reciben y se descartan sin guardar nada */
  enabled: boolean;
  /** Chats que el sistema no lee: personales, familia, proveedores. Sólo dígitos. */
  excludedNumbers: string[];
  /** Números del equipo (para cargar pedidos por mensaje y recibir el resumen) */
  staffNumbers: string[];
  /** Días que se conservan los mensajes */
  retentionDays: number;
  /** Lo que escribe el taller en el chat para que el pedido entre directo, sin pasar por la bandeja */
  confirmPhrase: string;
  /** Hora del resumen de cada mañana (HH:MM, hora del taller) */
  digestTime: string;
  /** Encendido: lo que la IA lee con seguridad se aplica solo (pedidos nuevos, cambios de estado, fechas, precios). Apagado: todo pasa por la bandeja. */
  autoApply: boolean;
}

export const DEFAULT_WA_SETTINGS: WhatsappSettings = { enabled: false, excludedNumbers: [], staffNumbers: [], retentionDays: 30, confirmPhrase: 'Pedido confirmado', digestTime: '09:00', autoApply: true };

/**
 * Lleva un teléfono escrito a mano al formato de WhatsApp (sólo dígitos, con país): 2255 12-3456 → 5492255123456.
 * Los que ya vienen completos o son de otro país quedan como están.
 */
export function waPhone(raw: unknown): string {
  let n = String(raw ?? '').replace(/\D/g, '');
  if (n.startsWith('00')) n = n.slice(2);
  if (n.length === 11 && n.startsWith('0')) n = n.slice(1); // 0 + característica + número
  if (n.length === 10) return `549${n}`; // característica + número
  if (n.length === 12 && n.startsWith('54')) return `549${n.slice(2)}`; // con país pero sin el 9 de celular
  return n;
}
