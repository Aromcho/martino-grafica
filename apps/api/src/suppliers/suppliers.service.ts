import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { isYmd, nowInStoreTz } from '../common/utils/time';
import { Database, InjectDb } from '../db/db.module';
import { supplierEntries, suppliers, type SupplierEntryKind } from '../db/schema';
import type { PaymentMethod } from '../orders/dto/order.dto';
import { CreateSupplierDto, SupplierEntryDto, UpdateSupplierDto } from './dto/supplier.dto';

const money = (n: number) => `$${n.toLocaleString('es-AR')}`;

export interface SupplierSummary {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  archived: boolean;
  /** Todo lo que se le compró */
  purchased: number;
  /** Todo lo que se le pagó */
  paid: number;
  /** Lo que se le debe (negativo: quedó a favor del taller) */
  balance: number;
  monthPurchased: number;
  monthPaid: number;
  lastDay: string | null;
  entries: number;
}

export interface SupplierList {
  items: SupplierSummary[];
  totals: { owed: number; inFavor: number; monthPurchased: number; monthPaid: number; month: string };
}

export interface SupplierEntry {
  id: string;
  kind: SupplierEntryKind;
  day: string;
  amount: number;
  description: string | null;
  method: PaymentMethod | null;
  user: string | null;
  createdAt: string;
  /** Lo que se le debía después de este movimiento */
  balanceAfter: number;
}

export interface SupplierDetail extends SupplierSummary {
  /** Del más nuevo al más viejo */
  items: SupplierEntry[];
}

type LedgerInput = { id: string; kind: SupplierEntryKind; day: string; amount: number; createdAt: string };

/** Ordena los movimientos por día (y por carga dentro del día) y calcula cuánto se debía después de cada uno. Devuelve del más nuevo al más viejo. */
export function ledger<T extends LedgerInput>(rows: T[]): (T & { balanceAfter: number })[] {
  const sorted = [...rows].sort((a, b) => a.day.localeCompare(b.day) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  let balance = 0;
  const out = sorted.map((r) => {
    balance += r.kind === 'PURCHASE' ? r.amount : -r.amount;
    return { ...r, balanceAfter: balance };
  });
  return out.reverse();
}

type SummaryRow = {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  archived: boolean;
  purchased: number;
  paid: number;
  month_purchased: number;
  month_paid: number;
  last_day: string | null;
  entries: number;
} & Record<string, unknown>;

const toSummary = (r: SummaryRow): SupplierSummary => {
  const purchased = Number(r.purchased);
  const paid = Number(r.paid);
  return {
    id: r.id,
    name: r.name,
    phone: r.phone,
    notes: r.notes,
    archived: r.archived,
    purchased,
    paid,
    balance: purchased - paid,
    monthPurchased: Number(r.month_purchased),
    monthPaid: Number(r.month_paid),
    lastDay: r.last_day,
    entries: Number(r.entries),
  };
};

/** Cuenta con cada proveedor: compras, pagos y lo que se le debe */
@Injectable()
export class SuppliersService {
  constructor(@InjectDb() private readonly db: Database) {}

  private async summaries(id?: string): Promise<SupplierSummary[]> {
    const monthFrom = `${nowInStoreTz().ymd.slice(0, 7)}-01`;
    const rows = await this.db.execute<SummaryRow>(sql`
      select s.id, s.name, s.phone, s.notes, s.archived,
             coalesce(sum(e.amount) filter (where e.kind = 'PURCHASE'), 0)::float8 as purchased,
             coalesce(sum(e.amount) filter (where e.kind = 'PAYMENT'), 0)::float8 as paid,
             coalesce(sum(e.amount) filter (where e.kind = 'PURCHASE' and e.day >= ${monthFrom}::date), 0)::float8 as month_purchased,
             coalesce(sum(e.amount) filter (where e.kind = 'PAYMENT' and e.day >= ${monthFrom}::date), 0)::float8 as month_paid,
             to_char(max(e.day), 'YYYY-MM-DD') as last_day,
             count(e.id)::int as entries
      from suppliers s
      left join supplier_entries e on e.supplier_id = s.id
      ${id ? sql`where s.id = ${id}` : sql``}
      group by s.id
      order by s.archived, (coalesce(sum(e.amount) filter (where e.kind = 'PURCHASE'), 0) - coalesce(sum(e.amount) filter (where e.kind = 'PAYMENT'), 0)) desc, lower(s.name)
    `);
    return rows.rows.map(toSummary);
  }

  /** Todos los proveedores (los archivados al final), con lo que se les debe y lo del mes */
  async list(): Promise<SupplierList> {
    const items = await this.summaries();
    const totals = { owed: 0, inFavor: 0, monthPurchased: 0, monthPaid: 0, month: nowInStoreTz().ymd.slice(0, 7) };
    for (const s of items) {
      if (s.balance > 0) totals.owed += s.balance;
      else totals.inFavor -= s.balance;
      totals.monthPurchased += s.monthPurchased;
      totals.monthPaid += s.monthPaid;
    }
    return { items, totals };
  }

  async detail(id: string): Promise<SupplierDetail> {
    const [summary] = await this.summaries(id);
    if (!summary) throw new NotFoundException('Proveedor no encontrado');
    const rows = await this.db.execute<{ id: string; kind: SupplierEntryKind; day: string; amount: number; description: string | null; method: string | null; user_name: string | null; created_at: string } & Record<string, unknown>>(sql`
      select e.id, e.kind, to_char(e.day, 'YYYY-MM-DD') as day, e.amount, e.description, e.method, u.name as user_name,
             to_char(e.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_at
      from supplier_entries e
      left join users u on u.id = e.user_id
      where e.supplier_id = ${id}
    `);
    const items = ledger(
      rows.rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        day: r.day,
        amount: Number(r.amount),
        description: r.description,
        method: (r.method as PaymentMethod | null) ?? null,
        user: r.user_name,
        createdAt: r.created_at,
      })),
    );
    return { ...summary, items };
  }

  private async assertFreeName(name: string, exceptId?: string) {
    const [hit] = await this.db
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(sql`lower(${suppliers.name}) = lower(${name})`)
      .limit(1);
    if (hit && hit.id !== exceptId) throw new ConflictException('Ya hay un proveedor con ese nombre');
  }

  async create(dto: CreateSupplierDto) {
    await this.assertFreeName(dto.name);
    const [row] = await this.db
      .insert(suppliers)
      .values({ name: dto.name, phone: dto.phone ?? null, notes: dto.notes ?? null })
      .returning({ id: suppliers.id });
    return this.detail(row.id);
  }

  async update(id: string, dto: UpdateSupplierDto) {
    if (dto.name !== undefined) await this.assertFreeName(dto.name, id);
    const patch: Partial<typeof suppliers.$inferInsert> = { updatedAt: new Date() };
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.phone !== undefined) patch.phone = dto.phone;
    if (dto.notes !== undefined) patch.notes = dto.notes;
    if (dto.archived !== undefined) patch.archived = dto.archived;
    const [row] = await this.db.update(suppliers).set(patch).where(eq(suppliers.id, id)).returning({ id: suppliers.id });
    if (!row) throw new NotFoundException('Proveedor no encontrado');
    return this.detail(id);
  }

  /** Sólo se borra si no tiene nada anotado: la cuenta no se pierde por un toque de más */
  async remove(id: string) {
    const s = await this.detail(id);
    if (s.entries > 0) throw new ConflictException('Tiene compras o pagos anotados: archivalo en vez de borrarlo');
    await this.db.delete(suppliers).where(eq(suppliers.id, id));
    return { id, name: s.name };
  }

  async addEntry(id: string, dto: SupplierEntryDto, userId?: string) {
    const today = nowInStoreTz().ymd;
    if (!isYmd(dto.day)) throw new BadRequestException('Fecha inválida');
    if (dto.day > today) throw new BadRequestException('La fecha no puede ser después de hoy');
    if (dto.kind === 'PURCHASE' && !dto.description) throw new BadRequestException('Anotá qué se compró');
    const s = await this.detail(id);
    await this.db.insert(supplierEntries).values({
      supplierId: id,
      kind: dto.kind,
      day: dto.day,
      amount: dto.amount,
      description: dto.description ?? null,
      method: dto.kind === 'PAYMENT' ? (dto.method ?? 'EFECTIVO') : null,
      userId: userId ?? null,
    });
    const detail = await this.detail(id);
    const what = dto.kind === 'PURCHASE' ? `compra de ${money(dto.amount)} a` : `pago de ${money(dto.amount)} a`;
    return { ...detail, activityLabel: `${what} ${s.name}` };
  }

  async removeEntry(id: string, entryId: string) {
    const [row] = await this.db
      .delete(supplierEntries)
      .where(and(eq(supplierEntries.id, entryId), eq(supplierEntries.supplierId, id)))
      .returning({ amount: supplierEntries.amount, kind: supplierEntries.kind });
    if (!row) throw new NotFoundException('Movimiento no encontrado');
    const detail = await this.detail(id);
    return { ...detail, activityLabel: `${row.kind === 'PURCHASE' ? 'compra' : 'pago'} de ${money(row.amount)} a ${detail.name}` };
  }
}
