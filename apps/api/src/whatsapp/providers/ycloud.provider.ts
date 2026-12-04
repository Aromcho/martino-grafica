import { createHmac, timingSafeEqual } from 'crypto';
import { Logger } from '@nestjs/common';
import { STORED_TYPES, type IncomingMessage, type ParsedWebhook, type StoredType } from '../whatsapp.types';
import type { DownloadedMedia, WebhookHeaders, WhatsappProvider } from './provider';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '');

/** Avisos con una firma más vieja que esto se rechazan (evita que alguien reenvíe uno viejo) */
const MAX_AGE_S = 10 * 60;
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

/**
 * Formato de YCloud (proveedor oficial de Meta, plan gratis, con coexistencia).
 * - whatsapp.inbound_message.received → lo que escribe el cliente (clave whatsappInboundMessage).
 * - whatsapp.smb.message.echoes → lo que el taller manda desde la app del celular (clave whatsappMessage).
 * - El resto (estados de entrega, historial al conectar, plantillas, contactos) no se guarda.
 * Firma: encabezado YCloud-Signature "t=<segundos>,s=<hex>" = HMAC-SHA256 de "<t>.<cuerpo tal cual>" con el secreto del webhook.
 * Los adjuntos traen un link que se baja con la clave de la API (encabezado X-API-Key) durante 30 días.
 */
export class YCloudProvider implements WhatsappProvider {
  readonly name = 'ycloud';
  private readonly logger = new Logger('WhatsApp · YCloud');

  constructor(
    private readonly webhookSecret: string | undefined,
    private readonly apiKey: string | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  get configured() {
    return !!this.webhookSecret;
  }

  verifySignature(rawBody: Buffer, headers: WebhookHeaders): boolean {
    if (!this.webhookSecret) return false;
    const header = headers['ycloud-signature'];
    const value = (Array.isArray(header) ? header[0] : header)?.trim();
    if (!value) return false;
    const parts = new Map(value.split(',').map((p) => p.trim().split('=', 2) as [string, string]));
    const t = parts.get('t');
    const s = parts.get('s');
    if (!t || !/^\d{9,11}$/.test(t) || !s || !/^[0-9a-f]{64}$/i.test(s)) return false;
    if (Math.abs(this.now() / 1000 - Number(t)) > MAX_AGE_S) return false;
    const expected = createHmac('sha256', this.webhookSecret).update(`${t}.`).update(rawBody).digest();
    const got = Buffer.from(s, 'hex');
    return got.length === expected.length && timingSafeEqual(got, expected);
  }

  /** YCloud no manda desafío al dar de alta el webhook */
  verifyChallenge(): string | null {
    return null;
  }

  parse(body: unknown): ParsedWebhook {
    const out: ParsedWebhook = { messages: [], edits: [], revoked: [], ignored: 0 };
    const event = obj(body);
    let msg: IncomingMessage | null = null;
    if (event?.type === 'whatsapp.inbound_message.received') msg = this.message(obj(event.whatsappInboundMessage), 'IN');
    else if (event?.type === 'whatsapp.smb.message.echoes') msg = this.message(obj(event.whatsappMessage), 'OUT');
    if (msg) out.messages.push(msg);
    else out.ignored++;
    return out;
  }

  /** Baja un audio o una foto con el link que vino en el aviso */
  async downloadMedia(link: string): Promise<DownloadedMedia | null> {
    // Sólo links seguros (o locales, para las pruebas): el link vino en un aviso firmado, pero igual no se sigue cualquier cosa
    if (!this.apiKey || !/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(link)) return null;
    try {
      const res = await fetch(link, { headers: { 'X-API-Key': this.apiKey }, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) {
        this.logger.warn(`No se pudo bajar un adjunto: ${res.status}`);
        return null;
      }
      const size = Number(res.headers.get('content-length') ?? 0);
      if (size > MAX_MEDIA_BYTES) return null;
      const data = Buffer.from(await res.arrayBuffer());
      if (data.length > MAX_MEDIA_BYTES) return null;
      return { data, mime: res.headers.get('content-type') ?? 'application/octet-stream' };
    } catch (err) {
      this.logger.warn(`No se pudo bajar un adjunto: ${(err as Error).message}`);
      return null;
    }
  }

  /** Texto y adjunto según el tipo. null si es un tipo que no se guarda. */
  private content(m: Json): Pick<IncomingMessage, 'type' | 'text' | 'mediaId' | 'mediaMime'> | null {
    const type = m.type;
    if (type === 'button') {
      const text = str(obj(m.button)?.text);
      return text ? { type: 'text', text } : null;
    }
    if (type === 'interactive') {
      const i = obj(m.interactive);
      const text = str(obj(i?.button_reply)?.title) ?? str(obj(i?.list_reply)?.title);
      return text ? { type: 'text', text } : null;
    }
    if (typeof type !== 'string' || !(STORED_TYPES as readonly string[]).includes(type)) return null;
    if (type === 'text') {
      const text = str(obj(m.text)?.body);
      return text ? { type: 'text', text } : null;
    }
    const media = obj(m[type]);
    // El link de YCloud hace de id del adjunto: con él (y la clave de la API) se baja después
    const link = str(media?.link);
    if (!link) return null;
    return { type: type as StoredType, text: str(media?.caption), mediaId: link, mediaMime: str(media?.mime_type) };
  }

  private message(m: Json | null, direction: 'IN' | 'OUT'): IncomingMessage | null {
    if (!m || m.groupId) return null; // los grupos no son charlas con clientes
    const content = this.content(m);
    const wamid = str(m.wamid) ?? str(m.id);
    // En un eco, "from" es el taller y "to" el cliente
    const phone = digits(direction === 'IN' ? m.from : m.to);
    const when = new Date(str(m.sendTime) ?? str(m.createTime) ?? '');
    if (!content || !wamid || phone.length < 8 || Number.isNaN(when.getTime())) return null;
    const name = direction === 'IN' ? str(obj(m.customerProfile)?.name) : undefined;
    return { ...content, wamid, direction, fromApp: direction === 'OUT', phone, contactName: name, contextWamid: str(obj(m.context)?.id), sentAt: when };
  }
}
