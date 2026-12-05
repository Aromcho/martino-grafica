import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, isNotNull, max, notInArray, or, sql } from 'drizzle-orm';
import { nowInStoreTz, STORE_TZ } from '../common/utils/time';
import { Database, InjectDb } from '../db/db.module';
import { waConversations, waMessages, waOrderDrafts, workOrders } from '../db/schema';
import { ORDER_STATUS_LABEL } from '../orders/orders.service';
import { AnalyzerService, IMAGE_MIMES, MAX_IMAGE_BYTES, type ChatImage, type ChatReading, type DraftFields } from './analyzer.service';
import { AutoChangesService, type KnownOrder } from './auto-changes.service';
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
/** Fotos del cliente que se le muestran a la IA por lectura (las últimas): comprobantes, diseños */
const MAX_IMAGES = 4;

export interface ChatLine {
  direction: 'IN' | 'OUT';
  type: string;
  text: string | null;
  /** null: todavía sin pasar a texto · '': audio sin voz */
  transcript: string | null;
  sentAt: Date;
  /** Número con el que la foto se le muestra a la IA */
  imageNo?: number;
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
      else if (l.type === 'image') body = `(foto${l.imageNo ? ` ${l.imageNo}` : ''})${caption}`;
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
 * le muestra a la IA la charla (con las fotos del cliente) y los pedidos que ya tiene ese cliente, y:
 * - con "Actualizar los pedidos solos" encendido y la IA segura, carga el pedido nuevo y aplica los cambios de los que ya existen;
 * - si la IA no está segura (o está apagado), deja una sola sugerencia por charla en la bandeja y notas en los pedidos.
 * Con proveedores y chats personales no toca pedidos; un proveedor nuevo se suma a la lista de Proveedores.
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
    private readonly auto: AutoChangesService,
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
    // Lo que ya se aprobó o descartó en la bandeja, o ya se aplicó solo, no se vuelve a leer
    const [decided] = await this.db
      .select({ at: max(waOrderDrafts.decidedAt) })
      .from(waOrderDrafts)
      .where(and(eq(waOrderDrafts.conversationId, c.id), inArray(waOrderDrafts.status, ['APPROVED', 'DISCARDED'])));
    const applied = await this.auto.seenUntil(c.id);
    const weekAgo = new Date(Date.now() - WINDOW_MS);
    const since = [decided?.at ?? null, applied].reduce<Date>((a, b) => (b && b > a ? b : a), weekAgo);

    const msgs = (
      await this.db
        .select()
        .from(waMessages)
        .where(and(eq(waMessages.conversationId, c.id), gt(waMessages.sentAt, since)))
        .orderBy(desc(waMessages.sentAt))
        .limit(MAX_LINES)
    ).reverse();
    // Sólo el taller escribió: se lee únicamente si ese cliente tiene pedidos abiertos ("ya está listo", "entregado")
    const known = await this.knownOrders(c);
    if (!msgs.length || (!msgs.some((m) => m.direction === 'IN') && !known.list.length)) return this.done(c);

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

    const lines: ChatLine[] = msgs.map((m) => ({ ...m }));
    const images = await this.images(msgs, lines);
    const chat = buildChat(lines);
    const read = await this.analyzer.analyze(chat, nowInStoreTz().ymd, known.list.length ? { text: known.text, numbers: new Set(known.list.map((o) => o.number)) } : undefined, images);
    if (!read) return; // la IA no respondió: se reintenta cuando vence la reserva
    await this.act(c, settings, msgs, chat, read, known);
    await this.done(c);
  }

  /** Qué hacer con lo que leyó la IA */
  private async act(c: Claimed, settings: WhatsappSettings, msgs: (typeof waMessages.$inferSelect)[], chat: string, read: ChatReading, known: { list: KnownOrder[] }) {
    if (read.kind === 'proveedor') {
      await this.auto.ensureSupplier(c);
      return;
    }
    if (read.kind !== 'cliente') return;
    const seenUntil = msgs[msgs.length - 1].sentAt;
    const values = this.draftValues(c, settings, msgs, chat, read.fields);
    if (settings.autoApply) {
      if (read.isOrder) {
        const complete = values.customerName.trim().length >= 2 && values.title.trim().length >= 1;
        if (read.sure && complete) await this.auto.createOrder(c, values, seenUntil);
        else await this.suggest(c, values);
      }
      if (read.changes.length) await this.auto.applyChanges(c, read.changes, new Map(known.list.map((o) => [o.number, o])), read.sure, seenUntil);
    } else if (read.isOrder) {
      await this.suggest(c, values);
    }
  }

  /** Fotos del cliente que se le muestran a la IA: las últimas de la charla, en formato y tamaño que acepta */
  private async images(msgs: (typeof waMessages.$inferSelect)[], lines: ChatLine[]): Promise<ChatImage[]> {
    const download = this.whatsapp.provider.downloadMedia?.bind(this.whatsapp.provider);
    if (!download) return [];
    const picked = msgs
      .map((m, i) => ({ m, i }))
      .filter(({ m }) => m.type === 'image' && m.direction === 'IN' && m.mediaId)
      .slice(-MAX_IMAGES);
    const out: ChatImage[] = [];
    for (const { m, i } of picked) {
      const media = await download(m.mediaId!);
      const mime = (media?.mime ?? m.mediaMime ?? '').split(';')[0].trim().toLowerCase();
      if (!media || !IMAGE_MIMES.includes(mime) || media.data.length > MAX_IMAGE_BYTES) continue;
      const n = out.length + 1;
      lines[i].imageNo = n;
      out.push({ n, mime, data: media.data });
    }
    return out;
  }

  private draftValues(c: Claimed, settings: WhatsappSettings, msgs: (typeof waMessages.$inferSelect)[], chat: string, f: DraftFields) {
    const phrase = settings.confirmPhrase.toLowerCase();
    const confirmedByShop = msgs.some((m) => m.direction === 'OUT' && (m.text ?? '').toLowerCase().includes(phrase));
    return {
      ...f,
      confirmed: f.confirmed || confirmedByShop,
      customerName: f.customerName || c.contact_name?.trim().slice(0, 80) || '',
      phone: f.phone ?? `+${c.phone}`,
      origin: msgs.some((m) => m.type === 'audio' && m.direction === 'IN') ? 'audio' : 'chat',
      excerpt: chat.slice(-4000),
      model: this.analyzer.model,
    };
  }

  /** Una sola sugerencia abierta por charla: si ya hay una, se actualiza con lo nuevo */
  private async suggest(c: Claimed, draft: ReturnType<ChatReaderService['draftValues']>) {
    const values = { ...draft, conversationId: c.id };
    const [open] = await this.db
      .select({ id: waOrderDrafts.id })
      .from(waOrderDrafts)
      .where(and(eq(waOrderDrafts.conversationId, c.id), eq(waOrderDrafts.status, 'NEW')))
      .orderBy(asc(waOrderDrafts.createdAt))
      .limit(1);
    if (open) await this.db.update(waOrderDrafts).set({ ...values, updatedAt: new Date() }).where(eq(waOrderDrafts.id, open.id));
    else await this.db.insert(waOrderDrafts).values(values);
  }

  /** Pedidos abiertos de ese cliente (por teléfono o porque salieron de esta charla), para que la IA no los repita y lea sus cambios */
  private async knownOrders(c: Claimed): Promise<{ list: KnownOrder[]; text: string }> {
    const linked = await this.db
      .select({ id: waOrderDrafts.orderId })
      .from(waOrderDrafts)
      .where(and(eq(waOrderDrafts.conversationId, c.id), isNotNull(waOrderDrafts.orderId)));
    const ids = linked.map((r) => r.id).filter((id): id is string => !!id);
    const rows = await this.db
      .select({
        id: workOrders.id,
        number: workOrders.number,
        title: workOrders.title,
        details: workOrders.details,
        status: workOrders.status,
        phone: workOrders.phone,
        dueDate: workOrders.dueDate,
        total: workOrders.total,
        paid: workOrders.paid,
      })
      .from(workOrders)
      .where(and(notInArray(workOrders.status, ['DELIVERED', 'CANCELLED']), ids.length ? or(isNotNull(workOrders.phone), inArray(workOrders.id, ids)) : isNotNull(workOrders.phone)))
      .orderBy(desc(workOrders.number))
      .limit(500);
    const fromChat = new Set(ids);
    const list = rows.filter((o) => fromChat.has(o.id) || (o.phone && waPhone(o.phone) === c.phone)).slice(0, 10);
    const text = list
      .map(
        (o) =>
          `#${String(o.number).padStart(4, '0')} · ${o.title}${o.details ? ` · ${o.details.replace(/\s+/g, ' ').slice(0, 160)}` : ''} (${ORDER_STATUS_LABEL[o.status]}${o.dueDate ? `, para el ${o.dueDate}` : ''}${o.total != null ? `, $${o.total.toLocaleString('es-AR')}` : ''})`,
      )
      .join('\n');
    return { list: list.map(({ phone: _phone, ...o }) => o), text };
  }
}
