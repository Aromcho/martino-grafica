import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import { Database, InjectDb } from '../db/db.module';
import { suppliers, waAutoChanges, waOrderDrafts, workOrders, type WorkOrderStatus } from '../db/schema';
import type { CreateOrderDto } from '../orders/dto/order.dto';
import { ORDER_STATUS_LABEL, OrdersService } from '../orders/orders.service';
import type { DraftFields, OrderChange } from './analyzer.service';
import { waPhone } from './whatsapp.types';

/** Un pedido ya cargado de ese cliente, tal como lo ve la lectura */
export interface KnownOrder {
  id: string;
  number: number;
  title: string;
  details: string | null;
  status: WorkOrderStatus;
  dueDate: string | null;
  total: number | null;
  paid: number;
}

/** Qué se puede deshacer y cómo se muestra */
type Kind = 'created' | 'status' | 'due_date' | 'total' | 'details' | 'note';
/** Trabajo y detalle se guardan juntos para poder volver atrás */
const job = (title: string, details: string | null) => JSON.stringify({ title, details });

const money = (n: number) => `$${n.toLocaleString('es-AR')}`;
const ref = (n: number) => `#${String(n).padStart(4, '0')}`;
const quoted = (q: string) => (q ? ` «${q}»` : '');
/** Cuánto tiempo se muestran los cambios automáticos en el panel */
const SHOW_DAYS = 3;

/**
 * Lo que la lectura de WhatsApp hace sola: cargar pedidos, moverlos de estado, cambiarles fecha o precio y anotar pagos.
 * Todo queda registrado (con lo que dijo el chat) para verlo en el panel y deshacerlo de un toque.
 * La plata nunca se cobra sola: un pago que aparece en el chat queda anotado en el pedido.
 */
@Injectable()
export class AutoChangesService {
  private readonly logger = new Logger('WhatsApp · automático');

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly orders: OrdersService,
  ) {}

  /** Lo último que se leyó de esa charla y ya se aplicó: lo anterior no se vuelve a aplicar */
  async seenUntil(conversationId: string): Promise<Date | null> {
    const [row] = await this.db
      .select({ at: sql<Date | null>`max(${waAutoChanges.seenUntil})` })
      .from(waAutoChanges)
      .where(eq(waAutoChanges.conversationId, conversationId));
    return row?.at ? new Date(row.at) : null;
  }

  private async log(orderId: string, conversationId: string, kind: Kind, from: string | null, to: string | null, quote: string, seenUntil: Date) {
    await this.db.insert(waAutoChanges).values({ orderId, conversationId, kind, fromValue: from, toValue: to, quote: quote.slice(0, 300) || null, seenUntil });
  }

  /**
   * Pedido nuevo que sale del chat: entra directo al tablero ("Por hacer" si el cliente confirmó, "A confirmar" si no).
   * Queda unido a la charla (como una sugerencia ya resuelta), así la próxima lectura lo conoce y no lo repite.
   */
  async createOrder(conv: { id: string }, f: DraftFields & { origin: string; excerpt: string; model: string }, seenUntil: Date) {
    const status = f.confirmed ? 'PENDING' : 'TO_CONFIRM';
    const notes = [
      'Lo cargó solo la lectura de WhatsApp.',
      f.deposit ? `Seña según el chat: ${money(f.deposit)} (sin registrar: cargala en Cobros cuando la veas)` : null,
      f.excerpt ? `Del chat: «${f.excerpt.slice(-800)}»` : null,
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 4000);
    const data: CreateOrderDto = {
      customerName: f.customerName,
      phone: f.phone,
      title: f.title,
      details: f.details,
      delivery: f.delivery,
      dueDate: f.dueDate,
      dueNote: f.dueNote,
      total: f.total,
      deposit: 0,
      notes,
      status,
    };
    const order = await this.orders.create(data, undefined, { source: 'whatsapp' });
    const draft = {
      ...f,
      phone: f.phone,
      status: 'APPROVED' as const,
      decidedAt: seenUntil,
      orderId: order.id,
      conversationId: conv.id,
    };
    const [open] = await this.db
      .select({ id: waOrderDrafts.id })
      .from(waOrderDrafts)
      .where(and(eq(waOrderDrafts.conversationId, conv.id), eq(waOrderDrafts.status, 'NEW')))
      .limit(1);
    if (open) await this.db.update(waOrderDrafts).set({ ...draft, updatedAt: new Date() }).where(eq(waOrderDrafts.id, open.id));
    else await this.db.insert(waOrderDrafts).values(draft);
    await this.log(order.id, conv.id, 'created', null, status, f.title, seenUntil);
    this.logger.log(`${order.ref} cargado solo desde WhatsApp (${ORDER_STATUS_LABEL[status]})`);
    return order;
  }

  /**
   * Lo que el chat dice de pedidos que ya existen. Con `sure` se aplica (estado, fecha, precio) y se anota la cita;
   * sin `sure` sólo se deja una nota en el pedido para que lo vea alguien.
   */
  async applyChanges(conv: { id: string }, changes: OrderChange[], known: Map<number, KnownOrder>, sure: boolean, seenUntil: Date) {
    for (const ch of changes) {
      const o = known.get(ch.number);
      if (!o) continue;
      try {
        if (!sure) {
          const what = [
            ch.status ? `pasarlo a «${ORDER_STATUS_LABEL[ch.status]}»` : null,
            ch.dueDate ? `entrega el ${ch.dueDate}` : null,
            ch.total != null ? `precio ${money(ch.total)}` : null,
            ch.paid != null ? `pago de ${money(ch.paid)}` : null,
            ch.title || ch.details ? `cambiar el trabajo a «${[ch.title, ch.details].filter(Boolean).join(' · ')}»` : null,
            ch.note,
          ].filter(Boolean);
          const summary = `Sin aplicar, no estaba claro: ${what.join(', ')}`;
          await this.orders.addNote(o.id, `WhatsApp (${summary.charAt(0).toLowerCase()}${summary.slice(1)}).${quoted(ch.quote)}`.slice(0, 1000));
          await this.log(o.id, conv.id, 'note', null, summary.slice(0, 300), ch.quote, seenUntil);
          continue;
        }
        const patch: { status?: WorkOrderStatus; dueDate?: string; total?: number; title?: string; details?: string | null } = {};
        if (ch.status && ch.status !== o.status) patch.status = ch.status;
        if (ch.dueDate && ch.dueDate !== o.dueDate) patch.dueDate = ch.dueDate;
        const totalOk = ch.total != null && ch.total !== o.total && ch.total >= o.paid;
        if (totalOk) patch.total = ch.total!;
        const title = ch.title ?? o.title;
        const details = ch.details ?? o.details;
        const jobChanged = title !== o.title || details !== o.details;
        if (jobChanged) Object.assign(patch, { title, details });
        if (Object.keys(patch).length) {
          await this.orders.update(o.id, patch);
          await this.orders.addNote(o.id, `Cambio automático por WhatsApp.${quoted(ch.quote)}`.slice(0, 1000));
          if (patch.status) await this.log(o.id, conv.id, 'status', o.status, patch.status, ch.quote, seenUntil);
          if (patch.dueDate) await this.log(o.id, conv.id, 'due_date', o.dueDate, patch.dueDate, ch.quote, seenUntil);
          if (patch.total != null) await this.log(o.id, conv.id, 'total', o.total == null ? null : String(o.total), String(patch.total), ch.quote, seenUntil);
          if (jobChanged) await this.log(o.id, conv.id, 'details', job(o.title, o.details), job(title, details), ch.quote, seenUntil);
          Object.assign(o, patch);
        }
        const notes = [
          ch.paid != null ? `Pago según el chat: ${money(ch.paid)} (sin registrar: cargalo en Cobros cuando lo veas)` : null,
          ch.total != null && !totalOk && ch.total !== o.total ? `Precio según el chat: ${money(ch.total)} (no se cambió: ya hay ${money(o.paid)} cobrados)` : null,
          ch.note ? `Según el chat: ${ch.note}` : null,
        ].filter((n): n is string => !!n);
        for (const n of notes) {
          await this.orders.addNote(o.id, `${n}${quoted(ch.quote)}`.slice(0, 1000));
          await this.log(o.id, conv.id, 'note', null, n.slice(0, 300), ch.quote, seenUntil);
        }
      } catch (err) {
        this.logger.warn(`No se pudo aplicar un cambio en ${ref(o.number)}: ${(err as Error).message}`);
      }
    }
  }

  /** Un proveedor que escribe al taller queda en la lista de Proveedores (sólo nombre y teléfono: las cuentas se cargan a mano) */
  async ensureSupplier(conv: { phone: string; contact_name: string | null }) {
    const all = await this.db.select({ id: suppliers.id, phone: suppliers.phone }).from(suppliers);
    if (all.some((s) => s.phone && waPhone(s.phone) === conv.phone)) return false;
    const name = (conv.contact_name?.trim() || `Proveedor +${conv.phone}`).slice(0, 80);
    const rows = await this.db
      .insert(suppliers)
      .values({ name, phone: `+${conv.phone}`, notes: 'Lo detectó la lectura de WhatsApp. Las compras y los pagos se cargan a mano.' })
      .onConflictDoNothing()
      .returning({ id: suppliers.id });
    if (rows.length) this.logger.log(`Proveedor nuevo detectado en WhatsApp: ${name}`);
    return rows.length > 0;
  }

  // ---------------------------------------------------------------- panel
  /** Lo que hizo WhatsApp en los últimos días, lo último arriba */
  async list() {
    const since = new Date(Date.now() - SHOW_DAYS * 86_400_000);
    const rows = await this.db
      .select({
        id: waAutoChanges.id,
        kind: waAutoChanges.kind,
        from: waAutoChanges.fromValue,
        to: waAutoChanges.toValue,
        quote: waAutoChanges.quote,
        createdAt: waAutoChanges.createdAt,
        undoneAt: waAutoChanges.undoneAt,
        orderId: workOrders.id,
        number: workOrders.number,
        customerName: workOrders.customerName,
        title: workOrders.title,
        details: workOrders.details,
        status: workOrders.status,
        dueDate: workOrders.dueDate,
        total: workOrders.total,
      })
      .from(waAutoChanges)
      .innerJoin(workOrders, eq(workOrders.id, waAutoChanges.orderId))
      .where(gte(waAutoChanges.createdAt, since))
      .orderBy(desc(waAutoChanges.createdAt))
      .limit(60);
    return {
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind as Kind,
        from: r.from,
        to: r.to,
        quote: r.quote,
        createdAt: r.createdAt,
        undoneAt: r.undoneAt,
        canUndo: !r.undoneAt && this.stillApplies(r.kind as Kind, r.to, r),
        order: { id: r.orderId, ref: ref(r.number), customerName: r.customerName, title: r.title, status: r.status },
      })),
    };
  }

  /** Sólo se deshace si el pedido sigue como lo dejó WhatsApp (si alguien ya lo tocó, manda lo que hizo esa persona) */
  private stillApplies(kind: Kind, to: string | null, o: { status: WorkOrderStatus; dueDate: string | null; total: number | null; title: string; details: string | null }) {
    if (kind === 'created') return o.status === to;
    if (kind === 'status') return o.status === to;
    if (kind === 'due_date') return o.dueDate === to;
    if (kind === 'total') return o.total != null && String(o.total) === to;
    if (kind === 'details') return job(o.title, o.details) === to;
    return false;
  }

  async undo(id: string, userId?: string) {
    const [row] = await this.db
      .select({
        c: waAutoChanges,
        o: { status: workOrders.status, dueDate: workOrders.dueDate, total: workOrders.total, paid: workOrders.paid, number: workOrders.number, customerName: workOrders.customerName, title: workOrders.title, details: workOrders.details },
      })
      .from(waAutoChanges)
      .innerJoin(workOrders, eq(workOrders.id, waAutoChanges.orderId))
      .where(eq(waAutoChanges.id, id));
    if (!row) throw new NotFoundException('No encontramos ese cambio');
    const { c, o } = row;
    if (c.undoneAt) throw new ConflictException('Ese cambio ya se deshizo');
    const kind = c.kind as Kind;
    if (kind === 'note') throw new BadRequestException('Las notas no se deshacen: borrala o ignorala en el pedido');
    if (!this.stillApplies(kind, c.toValue, o)) throw new ConflictException('El pedido ya cambió después: movelo a mano desde su ficha');

    // Se marca primero: dos toques seguidos no deshacen dos veces
    const [mark] = await this.db
      .update(waAutoChanges)
      .set({ undoneAt: new Date(), undoneBy: userId ?? null })
      .where(and(eq(waAutoChanges.id, id), isNull(waAutoChanges.undoneAt)))
      .returning({ id: waAutoChanges.id });
    if (!mark) throw new ConflictException('Ese cambio ya se deshizo');
    try {
      if (kind === 'created') {
        await this.orders.update(c.orderId, { status: 'CANCELLED' }, userId);
        await this.orders.addNote(c.orderId, 'Se deshizo la carga automática de WhatsApp: no era un pedido.', userId);
      } else if (kind === 'status') {
        await this.orders.update(c.orderId, { status: c.fromValue as WorkOrderStatus }, userId);
        await this.orders.addNote(c.orderId, 'Se deshizo el cambio automático de WhatsApp.', userId);
      } else if (kind === 'due_date') {
        await this.orders.update(c.orderId, { dueDate: c.fromValue }, userId);
      } else if (kind === 'total') {
        const before = c.fromValue == null ? null : Number(c.fromValue);
        if (before != null && before < o.paid) throw new BadRequestException(`Ya hay ${money(o.paid)} cobrados: el precio anterior es menor. Cambialo a mano.`);
        await this.orders.update(c.orderId, { total: before }, userId);
      } else if (kind === 'details') {
        const before = JSON.parse(c.fromValue ?? '{}') as { title?: string; details?: string | null };
        if (before.title) await this.orders.update(c.orderId, { title: before.title, details: before.details ?? null }, userId);
      }
    } catch (err) {
      await this.db.update(waAutoChanges).set({ undoneAt: null, undoneBy: null }).where(eq(waAutoChanges.id, id));
      throw err;
    }
    return { ok: true, activityLabel: `${ref(o.number)} · ${o.customerName}` };
  }

}
