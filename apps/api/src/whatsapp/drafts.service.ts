import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { and, desc, eq, lt } from 'drizzle-orm';
import { nowInStoreTz } from '../common/utils/time';
import { Database, InjectDb } from '../db/db.module';
import { waOrderDrafts } from '../db/schema';
import type { CreateOrderDto } from '../orders/dto/order.dto';
import { OrdersService } from '../orders/orders.service';
import { AnalyzerService, EMPTY_FIELDS } from './analyzer.service';
import type { ApproveDraftDto, IntakeMessageDto } from './dto/whatsapp.dto';
import { WhatsappService } from './whatsapp.service';
import { waPhone } from './whatsapp.types';

type Draft = typeof waOrderDrafts.$inferSelect;

/** Una sugerencia sin confirmar que nadie tocó en una semana deja de mostrarse */
const EXPIRE_AFTER_MS = 7 * 86_400_000;
const EXPIRE_EVERY_MS = 6 * 3600_000;
const money = (n: number) => `$${n.toLocaleString('es-AR')}`;

/**
 * Bandeja de sugerencias: pedidos armados a partir de un chat que esperan el visto bueno de alguien del taller.
 * Nada entra al tablero sin que una persona lo apruebe.
 */
@Injectable()
export class DraftsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('WhatsApp · sugerencias');
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly orders: OrdersService,
    private readonly analyzer: AnalyzerService,
    private readonly whatsapp: WhatsappService,
  ) {}

  onApplicationBootstrap() {
    void this.expire();
    this.timer = setInterval(() => void this.expire(), EXPIRE_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  private present(d: Draft) {
    return {
      id: d.id,
      origin: d.origin,
      confirmed: d.confirmed,
      customerName: d.customerName,
      phone: d.phone,
      title: d.title,
      details: d.details,
      delivery: d.delivery,
      dueDate: d.dueDate,
      dueNote: d.dueNote,
      total: d.total,
      deposit: d.deposit,
      excerpt: d.excerpt,
      /** La leyó la IA (si no, hay que completarla a mano) */
      ai: !!d.model,
      /** Tiene lo mínimo para aprobarla de un toque */
      complete: d.customerName.trim().length >= 2 && d.title.trim().length >= 1,
      createdAt: d.createdAt,
    };
  }

  async list() {
    const rows = await this.db.select().from(waOrderDrafts).where(eq(waOrderDrafts.status, 'NEW')).orderBy(desc(waOrderDrafts.createdAt)).limit(100);
    return { items: rows.map((d) => this.present(d)), ai: this.analyzer.configured };
  }

  /** Arma una sugerencia con un mensaje pegado en el panel. Con IA viene completa; sin IA queda el texto para completarla a mano. */
  async fromText(text: string, userId?: string) {
    const read = await this.analyzer.analyze(text, nowInStoreTz().ymd);
    const f = read?.fields ?? EMPTY_FIELDS;
    const [row] = await this.db
      .insert(waOrderDrafts)
      .values({ origin: 'pegado', ...f, excerpt: text.slice(0, 4000), model: read ? this.analyzer.model : null, createdBy: userId ?? null })
      .returning();
    return { draft: this.present(row), ai: !!read, isOrder: read?.isOrder ?? true };
  }

  /** Si el mensaje no se tiene que cargar (contacto excluido o ya cargado), el motivo. Se consulta antes de pasar un audio a texto. */
  async skipReason(dto: Pick<IntakeMessageDto, 'phone' | 'externalId'>) {
    const phone = dto.phone ? waPhone(dto.phone) : '';
    if (phone && (await this.whatsapp.settings()).excludedNumbers.includes(phone)) return { ok: true, created: false, skipped: 'contacto_excluido' as const };
    if (dto.externalId) {
      const [dup] = await this.db.select({ id: waOrderDrafts.id }).from(waOrderDrafts).where(eq(waOrderDrafts.externalId, dto.externalId));
      if (dup) return { ok: true, created: false, skipped: 'repetido' as const, id: dup.id };
    }
    return null;
  }

  /**
   * Mensaje que manda otro sistema (un flujo de n8n, el lector de chats). Entra a la misma bandeja:
   * no se guarda nada de los contactos excluidos, un mensaje repetido no se carga dos veces y,
   * salvo que se pida con `always`, sólo se arma la sugerencia si la IA ve un pedido.
   */
  async fromIntake(dto: IntakeMessageDto & { text: string }) {
    const skip = await this.skipReason(dto);
    if (skip) return skip;
    const read = await this.analyzer.analyze(dto.text, nowInStoreTz().ymd);
    if (!dto.always && !read) return { ok: true, created: false, skipped: 'sin_ia' as const };
    if (!dto.always && !read!.isOrder) return { ok: true, created: false, skipped: 'no_es_pedido' as const };
    const f = read?.fields ?? EMPTY_FIELDS;
    const [row] = await this.db
      .insert(waOrderDrafts)
      .values({
        origin: dto.audio ? 'audio' : 'chat',
        ...f,
        customerName: f.customerName || dto.contactName?.trim().slice(0, 80) || '',
        phone: f.phone ?? (dto.phone?.trim() && /^[\d\s()+-]{6,24}$/.test(dto.phone.trim()) ? dto.phone.trim() : null),
        excerpt: dto.text.slice(0, 4000),
        externalId: dto.externalId?.trim() || null,
        model: read ? this.analyzer.model : null,
      })
      .onConflictDoNothing({ target: waOrderDrafts.externalId })
      .returning();
    // Dos avisos del mismo mensaje a la vez: gana el primero
    if (!row) return { ok: true, created: false, skipped: 'repetido' as const };
    return { ok: true, created: true, id: row.id, ai: !!read, confirmed: row.confirmed };
  }

  /**
   * Convierte la sugerencia en pedido. Lo que venga corregido desde el panel pisa lo de la sugerencia.
   * La seña sólo se registra si la carga una persona: lo que dijo el chat queda anotado, no cobrado.
   */
  async approve(id: string, dto: ApproveDraftDto, userId?: string) {
    const [d] = await this.db
      .update(waOrderDrafts)
      .set({ status: 'APPROVED', decidedBy: userId ?? null, decidedAt: new Date() })
      .where(and(eq(waOrderDrafts.id, id), eq(waOrderDrafts.status, 'NEW')))
      .returning();
    if (!d) throw await this.gone(id);
    try {
      const customerName = (dto.customerName ?? d.customerName).trim();
      const title = (dto.title ?? d.title).trim();
      if (customerName.length < 2 || !title) throw new BadRequestException('Falta el nombre del cliente o qué pidió: tocá «Revisar» para completarlo');
      const dueDate = dto.dueDate !== undefined ? dto.dueDate : d.dueDate;
      const notes = [
        dto.notes ?? null,
        dto.deposit === undefined && d.deposit ? `Seña según el chat: ${money(d.deposit)} (sin registrar: cargala en Cobros cuando la veas)` : null,
        d.excerpt ? `Del chat: «${d.excerpt.slice(0, 800)}${d.excerpt.length > 800 ? '…' : ''}»` : null,
      ]
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 4000);
      const data: CreateOrderDto = {
        customerName,
        phone: dto.phone !== undefined ? dto.phone : d.phone,
        title,
        details: dto.details !== undefined ? dto.details : d.details,
        delivery: dto.delivery ?? d.delivery,
        dueDate,
        dueNote: dto.dueNote !== undefined ? dto.dueNote : d.dueNote,
        total: dto.total !== undefined ? dto.total : d.total,
        deposit: dto.deposit ?? 0,
        depositMethod: dto.depositMethod,
        notes: notes || null,
        status: dto.status ?? 'PENDING',
      };
      const order = await this.orders.create(data, userId, { source: 'whatsapp' });
      await this.db.update(waOrderDrafts).set({ orderId: order.id }).where(eq(waOrderDrafts.id, id));
      return order;
    } catch (err) {
      // No se pudo crear el pedido: la sugerencia vuelve a la bandeja
      await this.db.update(waOrderDrafts).set({ status: 'NEW', decidedBy: null, decidedAt: null }).where(eq(waOrderDrafts.id, id));
      throw err;
    }
  }

  async discard(id: string, reason: string | null | undefined, userId?: string) {
    const [d] = await this.db
      .update(waOrderDrafts)
      .set({ status: 'DISCARDED', decidedBy: userId ?? null, decidedAt: new Date(), discardReason: reason ?? null })
      .where(and(eq(waOrderDrafts.id, id), eq(waOrderDrafts.status, 'NEW')))
      .returning({ id: waOrderDrafts.id });
    if (!d) throw await this.gone(id);
    return { ok: true };
  }

  /** Vuelve a la bandeja una sugerencia descartada por error */
  async restore(id: string) {
    const [d] = await this.db
      .update(waOrderDrafts)
      .set({ status: 'NEW', decidedBy: null, decidedAt: null, discardReason: null })
      .where(and(eq(waOrderDrafts.id, id), eq(waOrderDrafts.status, 'DISCARDED')))
      .returning();
    if (!d) throw await this.gone(id);
    return this.present(d);
  }

  private async gone(id: string) {
    const [row] = await this.db.select({ status: waOrderDrafts.status }).from(waOrderDrafts).where(eq(waOrderDrafts.id, id));
    return row ? new ConflictException('Esa sugerencia ya la resolvió otra persona') : new NotFoundException('No encontramos esa sugerencia');
  }

  async expire() {
    try {
      const rows = await this.db
        .update(waOrderDrafts)
        .set({ status: 'EXPIRED' })
        .where(and(eq(waOrderDrafts.status, 'NEW'), eq(waOrderDrafts.confirmed, false), lt(waOrderDrafts.createdAt, new Date(Date.now() - EXPIRE_AFTER_MS))))
        .returning({ id: waOrderDrafts.id });
      if (rows.length) this.logger.log(`${rows.length} sugerencias sin confirmar de más de 7 días salieron de la bandeja`);
      return rows.length;
    } catch (err) {
      this.logger.error(`No se pudieron vencer las sugerencias viejas: ${(err as Error).message}`);
      return 0;
    }
  }
}
