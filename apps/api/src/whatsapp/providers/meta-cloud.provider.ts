import { createHmac, timingSafeEqual } from 'crypto';
import { STORED_TYPES, type IncomingMessage, type ParsedWebhook, type StoredType } from '../whatsapp.types';
import type { WebhookHeaders, WhatsappProvider } from './provider';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '');

/**
 * Formato de la Cloud API de Meta (el mismo que reenvían varios proveedores).
 * - Campo "messages": lo que escribe el cliente.
 * - Campo "smb_message_echoes": lo que el taller responde desde la app del celular (coexistencia).
 *   Meta documenta ecos de texto, imagen, video, documento, edición y borrado; los audios del taller no figuran.
 */
export class MetaCloudProvider implements WhatsappProvider {
  readonly name = 'meta';

  constructor(
    private readonly appSecret: string | undefined,
    private readonly verifyToken: string | undefined,
  ) {}

  get configured() {
    return !!this.appSecret;
  }

  /** X-Hub-Signature-256: sha256=<HMAC del cuerpo con el secreto de la app> */
  verifySignature(rawBody: Buffer, headers: WebhookHeaders): boolean {
    if (!this.appSecret) return false;
    const header = headers['x-hub-signature-256'];
    const given = (Array.isArray(header) ? header[0] : header)?.trim();
    if (!given?.startsWith('sha256=')) return false;
    const expected = createHmac('sha256', this.appSecret).update(rawBody).digest();
    const got = Buffer.from(given.slice(7), 'hex');
    return got.length === expected.length && timingSafeEqual(got, expected);
  }

  verifyChallenge(query: Record<string, unknown>): string | null {
    if (!this.verifyToken) return null;
    const token = str(query['hub.verify_token']);
    const challenge = str(query['hub.challenge']);
    if (query['hub.mode'] !== 'subscribe' || !token || !challenge) return null;
    const a = Buffer.from(token);
    const b = Buffer.from(this.verifyToken);
    return a.length === b.length && timingSafeEqual(a, b) ? challenge : null;
  }

  parse(body: unknown): ParsedWebhook {
    const out: ParsedWebhook = { messages: [], edits: [], revoked: [], ignored: 0 };
    for (const entry of arr(obj(body)?.entry)) {
      for (const change of arr(obj(entry)?.changes)) {
        const field = obj(change)?.field;
        const value = obj(obj(change)?.value);
        if (!value) continue;

        if (field === 'messages') {
          const names = new Map<string, string>();
          for (const c of arr(value.contacts)) {
            const name = str(obj(obj(c)?.profile)?.name);
            if (name) names.set(digits(obj(c)?.wa_id), name);
          }
          for (const m of arr(value.messages)) {
            const msg = this.message(obj(m), 'IN');
            if (!msg) out.ignored++;
            else out.messages.push({ ...msg, contactName: names.get(msg.phone) });
          }
          out.ignored += arr(value.statuses).length;
        } else if (field === 'smb_message_echoes') {
          for (const e of arr(value.message_echoes)) {
            const echo = obj(e);
            if (echo?.type === 'revoke') {
              const id = str(obj(echo.revoke)?.original_message_id);
              if (id) out.revoked.push(id);
              else out.ignored++;
            } else if (echo?.type === 'edit') {
              const edit = obj(echo.edit);
              const id = str(edit?.original_message_id);
              const text = this.content(obj(edit?.message))?.text;
              if (id && text) out.edits.push({ wamid: id, text });
              else out.ignored++;
            } else {
              const msg = this.message(echo, 'OUT');
              if (msg) out.messages.push(msg);
              else out.ignored++;
            }
          }
        } else out.ignored++;
      }
    }
    return out;
  }

  /** Texto y adjunto de un mensaje, según su tipo. null si es un tipo que no se guarda. */
  private content(m: Json | null): Pick<IncomingMessage, 'type' | 'text' | 'mediaId' | 'mediaMime'> | null {
    if (!m) return null;
    const type = m.type;
    // Respuestas a botones y listas: cuentan como texto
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
    const mediaId = str(media?.id);
    if (!mediaId) return null;
    return { type: type as StoredType, text: str(media?.caption), mediaId, mediaMime: str(media?.mime_type) };
  }

  private message(m: Json | null, direction: 'IN' | 'OUT'): IncomingMessage | null {
    const content = this.content(m);
    const wamid = str(m?.id);
    // En un eco, "from" es el taller y "to" el cliente
    const phone = digits(direction === 'IN' ? m?.from : m?.to);
    const seconds = Number(m?.timestamp);
    if (!m || !content || !wamid || phone.length < 8 || !Number.isFinite(seconds) || seconds <= 0) return null;
    return { ...content, wamid, direction, fromApp: direction === 'OUT', phone, contextWamid: str(obj(m.context)?.id), sentAt: new Date(seconds * 1000) };
  }
}
