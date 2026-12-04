import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, isNotNull, max, notInArray, or, sql } from 'drizzle-orm';
import { nowInStoreTz, STORE_TZ } from '../common/utils/time';
import { Database, InjectDb } from '../db/db.module';
import { waConversations, waMessages, waOrderDrafts, workOrders } from '../db/schema';
import { ORDER_STATUS_LABEL } from '../orders/orders.service';
import { AnalyzerService, type DraftFields } from './analyzer.service';
import { TranscriberService } from './transcriber.service';
import { WhatsappService } from './whatsapp.service';
import { waPhone, type WhatsappSettings } from './whatsapp.types';

/** Cada cuánto se fija si hay charlas para leer (configurable para las pruebas) */
const TICK_MS = Number(process.env.WA_READ_EVERY_MS) || 30_000;
/** Mientras se lee una charla queda reservada; si algo falla (la IA no responde), se vuelve a intentar pasado este tiempo */
const LEASE_MS = 10 * 60_000;
const BATCH = 5;
/** Lo que se le pasa a la IA: la charla de los últimos días, sin lo que ya se decidió en la bandeja */
const WINDOW_MS = 7 * 86_400_000;
const MAX_LINES = 40;

export interface ChatLine {
  direction: 'IN' | 'OUT';
  type: string;
  text: string | null;
  /** null: todavía sin pasar a texto · '': audio sin voz */
  transcript: string | null;
  sentAt: Date;
}

const when = new Intl.DateTimeFormat('es-AR', { timeZone: STORE_TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const stamp = (d: Date) => {
  const p = Object.fromEntries(when.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day.padStart(2, '0')}/${p.month.padStart(2, '0')} ${p.hour.padStart(2, '0')}:${p.minute}`;
};
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** La charla como la lee la IA: "[04/12 10:15] Cliente: …" / "Taller: …", con los audios ya pasados a texto */
export function buildChat(lines: ChatLine[]): string {
  return lines
    .map((l) => {
      const who = l.direction === 'IN' ? 'Cliente' : 'Taller';
      const caption = l.text ? ` ${oneLine(l.text)}` : '';
      let body: string;
      if (l.type === 'audio') body = l.transcript ? `(audio) ${oneLine(l.transcript)}` : l.transcript === '' ? '(audio sin voz)' : '(audio que no se pudo pasar a texto)';
      else if (l.type === 'image') body = `(foto)${caption}`;
      else if (l.type === 'video') body = `(video)${caption}`;
      else if (l.type === 'document') body = `(archivo)${caption}`;
      else body = oneLine(l.text ?? '');
      return `[${stamp(l.sentAt)}] ${who}: ${body}`;
    })
    .join('\n');
}

type Claimed = { id: string; phone: string; contact_name: string | null } & Record<string, unknown>;

/**
 * Lectura automática: toma las charlas que se calmaron (3 minutos sin mensajes nuevos), pasa los audios a texto,
 * le da la charla a la IA y deja (o actualiza) una sola sugerencia por charla en la bandeja.
 * Nada entra al tablero sin que alguien del taller lo apruebe.
 */
@Injectable()
export class ChatReaderService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('WhatsApp · lectura');
  private timer?: NodeJS.Timeout;
  private running = false;
  private warnedNoAi = false;

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly whatsapp: WhatsappService,
    private readonly analyzer: AnalyzerService,
    private readonly transcriber: TranscriberService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const settings = await this.whatsapp.settings();
      if (!settings.enabled) return;
      // Sin IA no se lee nada: las charlas quedan pendientes y se leen apenas se cargue la clave
      if (!this.analyzer.configured) {
        if (!this.warnedNoAi) this.logger.warn('Hay charlas para leer pero falta la clave de la IA (ANTHROPIC_API_KEY)');
        this.warnedNoAi = true;
        return;
      }
      for (const c of await this.claim()) {
        try {
          await this.read(c, settings);
        } catch (err) {
          this.logger.error(`No se pudo leer una charla: ${(err as Error).message}`);
        }
      }
    } catch (err) {
      this.logger.error(`Falló la lectura de charlas: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** Reserva las charlas vencidas (dos procesos no leen la misma) */
  private async claim(): Promise<(Claimed & { lease: string })[]> {
    const lease = new Date(Date.now() + LEASE_MS).toISOString();
    const rows = await this.db.execute<Claimed>(sql`
      update ${waConversations} set analyze_after = ${lease}::timestamptz
      where id in (
        select id from ${waConversations}
        where analyze_after <= now()
        order by analyze_after
        limit ${BATCH}
        for update skip locked
      )
      returning id, phone, contact_name
    `);
    return rows.rows.map((r) => ({ ...r, lease }));
  }

  /** Listo: se limpia la marca, salvo que haya entrado otro mensaje mientras tanto (ese vuelve a correr el reloj) */
  private async done(c: { id: string; lease: string }) {
    await this.db
      .update(waConversations)
      .set({ analyzeAfter: null, lastAnalyzedAt: new Date() })
      .where(and(eq(waConversations.id, c.id), sql`${waConversations.analyzeAfter} = ${c.lease}::timestamptz`));
  }

  async read(c: Claimed & { lease: string }, settings: WhatsappSettings) {
    // Lo que ya se aprobó o descartó en la bandeja no se vuelve a sugerir
    const [decided] = await this.db
      .select({ at: max(waOrderDrafts.decidedAt) })
      .from(waOrderDrafts)
      .where(and(eq(waOrderDrafts.conversationId, c.id), inArray(waOrderDrafts.status, ['APPROVED', 'DISCARDED'])));
    const weekAgo = new Date(Date.now() - WINDOW_MS);
    const since = decided?.at && decided.at > weekAgo ? decided.at : weekAgo;

    const msgs = (
      await this.db
        .select()
        .from(waMessages)
        .where(and(eq(waMessages.conversationId, c.id), gt(waMessages.sentAt, since)))
        .orderBy(desc(waMessages.sentAt))
        .limit(MAX_LINES)
    ).reverse();
    if (!msgs.some((m) => m.direction === 'IN')) return this.done(c);

    // Audios: se pasan a texto una sola vez y queda guardado
    for (const m of msgs) {
      if (m.type !== 'audio' || m.transcript !== null || !m.mediaId) continue;
      const media = await this.whatsapp.provider.downloadMedia?.(m.mediaId);
      if (!media) continue;
      const t = await this.transcriber.transcribe(media.data, media.mime, 'audio.ogg');
      const transcript = t.ok ? t.text.slice(0, 8000) : t.reason === 'ilegible' ? '' : null;
      if (transcript === null) continue;
      await this.db.update(waMessages).set({ transcript }).where(eq(waMessages.id, m.id));
      m.transcript = transcript;
    }

    const chat = buildChat(msgs);
    const read = await this.analyzer.analyze(chat, nowInStoreTz().ymd, await this.knownOrders(c));
    if (!read) return; // la IA no respondió: se reintenta cuando vence la reserva
    if (read.isOrder) await this.suggest(c, settings, msgs, chat, read.fields);
    await this.done(c);
  }

  /** Una sola sugerencia abierta por charla: si ya hay una, se actualiza con lo nuevo */
  private async suggest(c: Claimed, settings: WhatsappSettings, msgs: (typeof waMessages.$inferSelect)[], chat: string, f: DraftFields) {
    const phrase = settings.confirmPhrase.toLowerCase();
    const confirmedByShop = msgs.some((m) => m.direction === 'OUT' && (m.text ?? '').toLowerCase().includes(phrase));
    const values = {
      ...f,
      confirmed: f.confirmed || confirmedByShop,
      customerName: f.customerName || c.contact_name?.trim().slice(0, 80) || '',
      phone: f.phone ?? `+${c.phone}`,
      origin: msgs.some((m) => m.type === 'audio' && m.direction === 'IN') ? 'audio' : 'chat',
      excerpt: chat.slice(-4000),
      model: this.analyzer.model,
      conversationId: c.id,
    };
    const [open] = await this.db
      .select({ id: waOrderDrafts.id })
      .from(waOrderDrafts)
      .where(and(eq(waOrderDrafts.conversationId, c.id), eq(waOrderDrafts.status, 'NEW')))
      .orderBy(asc(waOrderDrafts.createdAt))
      .limit(1);
    if (open) await this.db.update(waOrderDrafts).set({ ...values, updatedAt: new Date() }).where(eq(waOrderDrafts.id, open.id));
    else await this.db.insert(waOrderDrafts).values(values);
  }

  /** Pedidos abiertos de ese cliente (por teléfono o porque salieron de esta charla), para que la IA no los repita */
  private async knownOrders(c: Claimed): Promise<string | undefined> {
    const linked = await this.db
      .select({ id: waOrderDrafts.orderId })
      .from(waOrderDrafts)
      .where(and(eq(waOrderDrafts.conversationId, c.id), isNotNull(waOrderDrafts.orderId)));
    const ids = linked.map((r) => r.id).filter((id): id is string => !!id);
    const rows = await this.db
      .select({ id: workOrders.id, number: workOrders.number, title: workOrders.title, status: workOrders.status, phone: workOrders.phone })
      .from(workOrders)
      .where(and(notInArray(workOrders.status, ['DELIVERED', 'CANCELLED']), ids.length ? or(isNotNull(workOrders.phone), inArray(workOrders.id, ids)) : isNotNull(workOrders.phone)))
      .orderBy(desc(workOrders.number))
      .limit(500);
    const fromChat = new Set(ids);
    const list = rows.filter((o) => fromChat.has(o.id) || (o.phone && waPhone(o.phone) === c.phone)).slice(0, 10);
    if (!list.length) return undefined;
    return list.map((o) => `#${String(o.number).padStart(4, '0')} · ${o.title} (${ORDER_STATUS_LABEL[o.status]})`).join('\n');
  }
}
