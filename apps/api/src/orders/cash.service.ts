import { BadRequestException, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { BusinessInfo, BusinessService } from '../business/business.service';
import { addDays, daysBetween, dayStart, isYmd, nowInStoreTz, STORE_TZ } from '../common/utils/time';
import { Database, InjectDb } from '../db/db.module';
import { WorkOrderStatus } from '../db/schema';
import { buildCashXlsx } from './cash-xlsx';
import { PAYMENT_METHODS, PaymentMethod } from './dto/order.dto';

/**
 * Qué fue cada cobro dentro de su pedido:
 * SENA = primer pago y todavía queda saldo · A_CUENTA = otro pago parcial ·
 * SALDO = el pago que termina de cancelar · TOTAL = un solo pago por todo
 */
export type CashConcept = 'SENA' | 'A_CUENTA' | 'SALDO' | 'TOTAL';
export const CASH_CONCEPT_LABEL: Record<CashConcept, string> = { SENA: 'Seña', A_CUENTA: 'Pago a cuenta', SALDO: 'Saldo', TOTAL: 'Pago total' };

export type ByMethod = Record<PaymentMethod, number>;

export interface CashPayment {
  id: string;
  amount: number;
  method: PaymentMethod;
  concept: CashConcept;
  /** Nota que escribió quien cobró (las automáticas "Seña" y "Pago total" no se repiten) */
  note: string | null;
  paidAt: string;
  user: string | null;
  order: { id: string; ref: string; customerName: string; title: string; total: number | null; balance: number; status: WorkOrderStatus };
}

/** Plata que salió: un pago a un proveedor */
export interface CashOutflow {
  id: string;
  amount: number;
  method: PaymentMethod;
  note: string | null;
  createdAt: string;
  user: string | null;
  supplier: { id: string; name: string };
}

export interface CashDay {
  day: string;
  /** Lo que entró (señas y cobros) */
  amount: number;
  count: number;
  byMethod: ByMethod;
  payments: CashPayment[];
  /** Lo que salió (pagos a proveedores) */
  out: number;
  outflows: CashOutflow[];
}

export interface CashReport {
  from: string;
  to: string;
  today: string;
  /** Totales fijos para las tarjetas de arriba, sin importar el rango elegido */
  quick: { today: number; week: number; month: number; outToday: number; outWeek: number; outMonth: number; weekFrom: string; monthFrom: string };
  total: { amount: number; count: number; byMethod: ByMethod };
  /** Pagos a proveedores en el rango */
  out: { amount: number; count: number; byMethod: ByMethod };
  /** Días con movimientos, del más nuevo al más viejo */
  days: CashDay[];
  /** true si el rango tenía más cobros de los que se devuelven */
  truncated: boolean;
}

/** Tope de días por consulta y de cobros devueltos (un taller carga decenas por día, no miles) */
const MAX_RANGE_DAYS = 366;
const MAX_ROWS = 5000;
const AUTO_NOTES = new Set(['Seña', 'Pago total']);

const emptyByMethod = (): ByMethod => Object.fromEntries(PAYMENT_METHODS.map((m) => [m, 0])) as ByMethod;
const pad = (n: number) => `#${String(n).padStart(4, '0')}`;

type Row = {
  id: string;
  amount: number;
  method: string;
  note: string | null;
  n: number;
  acc: number;
  day: string;
  paid_at: string;
  order_id: string;
  number: number;
  customer_name: string;
  title: string;
  total: number | null;
  paid: number;
  status: WorkOrderStatus;
  user_name: string | null;
} & Record<string, unknown>;

type OutRow = { id: string; amount: number; method: string | null; description: string | null; day: string; created_at: string; supplier_id: string; supplier_name: string; user_name: string | null } & Record<string, unknown>;

const asMethod = (m: string | null): PaymentMethod => ((PAYMENT_METHODS as readonly string[]).includes(m ?? '') ? (m as PaymentMethod) : 'OTRO');

/** Caja del taller: la plata que entró (señas y cobros de los pedidos) y la que salió (pagos a proveedores), día por día y por medio de pago */
@Injectable()
export class CashService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly business: BusinessService,
  ) {}

  /** Sin fechas: del 1° del mes hasta hoy. Con una sola: ese día. Al revés: se dan vuelta. */
  resolveRange(input: { from?: string; to?: string }, today = nowInStoreTz().ymd) {
    for (const v of [input.from, input.to]) if (v !== undefined && v !== '' && !isYmd(v)) throw new BadRequestException('Fecha inválida: usá el formato AAAA-MM-DD');
    let from = input.from || input.to || `${today.slice(0, 7)}-01`;
    let to = input.to || input.from || today;
    if (from > to) [from, to] = [to, from];
    if (daysBetween(from, to) + 1 > MAX_RANGE_DAYS) throw new BadRequestException('Elegí un rango de hasta un año');
    return { from, to };
  }

  async report(input: { from?: string; to?: string } = {}): Promise<CashReport> {
    const now = nowInStoreTz();
    const today = now.ymd;
    const { from, to } = this.resolveRange(input, today);
    const start = dayStart(from).toISOString();
    const end = dayStart(addDays(to, 1)).toISOString();

    // Semana de lunes a domingo
    const weekFrom = addDays(today, -((now.weekday + 6) % 7));
    const monthFrom = `${today.slice(0, 7)}-01`;
    const quickStart = dayStart(weekFrom < monthFrom ? weekFrom : monthFrom).toISOString();
    const tomorrow = dayStart(addDays(today, 1)).toISOString();

    const [rows, quick, outRows, outQuick] = await Promise.all([
      // n y acc: qué número de pago es dentro de su pedido y cuánto llevaba pagado hasta ahí (para saber si fue seña o saldo)
      this.db.execute<Row>(sql`
        with p as (
          select wp.id, wp.order_id, wp.amount, wp.method, wp.note, wp.paid_at, wp.created_at, wp.user_id,
                 (row_number() over w)::int as n,
                 (sum(wp.amount) over w)::float8 as acc
          from work_order_payments wp
          window w as (partition by wp.order_id order by wp.paid_at, wp.created_at, wp.id)
        )
        select p.id, p.amount, p.method, p.note, p.n, p.acc,
               to_char(p.paid_at at time zone ${STORE_TZ}, 'YYYY-MM-DD') as day,
               to_char(p.paid_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as paid_at,
               o.id as order_id, o.number, o.customer_name, o.title, o.total, o.paid, o.status,
               u.name as user_name
        from p
        join work_orders o on o.id = p.order_id
        left join users u on u.id = p.user_id
        where p.paid_at >= ${start}::timestamptz and p.paid_at < ${end}::timestamptz
        order by p.paid_at desc, p.created_at desc, p.id desc
        limit ${MAX_ROWS + 1}
      `),
      this.db.execute<{ today: number; week: number; month: number }>(sql`
        select coalesce(sum(amount) filter (where paid_at >= ${dayStart(today).toISOString()}::timestamptz), 0)::float8 as today,
               coalesce(sum(amount) filter (where paid_at >= ${dayStart(weekFrom).toISOString()}::timestamptz), 0)::float8 as week,
               coalesce(sum(amount) filter (where paid_at >= ${dayStart(monthFrom).toISOString()}::timestamptz), 0)::float8 as month
        from work_order_payments
        where paid_at >= ${quickStart}::timestamptz and paid_at < ${tomorrow}::timestamptz
      `),
      // Los pagos a proveedores se anotan con su día real (no con la hora de carga)
      this.db.execute<OutRow>(sql`
        select e.id, e.amount, e.method, e.description, to_char(e.day, 'YYYY-MM-DD') as day,
               to_char(e.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at,
               s.id as supplier_id, s.name as supplier_name, u.name as user_name
        from supplier_entries e
        join suppliers s on s.id = e.supplier_id
        left join users u on u.id = e.user_id
        where e.kind = 'PAYMENT' and e.day >= ${from}::date and e.day <= ${to}::date
        order by e.day desc, e.created_at desc, e.id desc
        limit ${MAX_ROWS + 1}
      `),
      this.db.execute<{ today: number; week: number; month: number }>(sql`
        select coalesce(sum(amount) filter (where day = ${today}::date), 0)::float8 as today,
               coalesce(sum(amount) filter (where day >= ${weekFrom}::date), 0)::float8 as week,
               coalesce(sum(amount) filter (where day >= ${monthFrom}::date), 0)::float8 as month
        from supplier_entries
        where kind = 'PAYMENT' and day >= least(${weekFrom}::date, ${monthFrom}::date) and day <= ${today}::date
      `),
    ]);

    const truncated = rows.rows.length > MAX_ROWS || outRows.rows.length > MAX_ROWS;
    const list = rows.rows.slice(0, MAX_ROWS);
    const days = new Map<string, CashDay>();
    const total = { amount: 0, count: 0, byMethod: emptyByMethod() };
    const out = { amount: 0, count: 0, byMethod: emptyByMethod() };
    const dayOf = (day: string) => {
      let d = days.get(day);
      if (!d) days.set(day, (d = { day, amount: 0, count: 0, byMethod: emptyByMethod(), payments: [], out: 0, outflows: [] }));
      return d;
    };

    for (const r of list) {
      const method = (PAYMENT_METHODS as readonly string[]).includes(r.method) ? (r.method as PaymentMethod) : 'OTRO';
      const amount = Number(r.amount);
      const orderTotal = r.total == null ? null : Number(r.total);
      const first = Number(r.n) === 1;
      const completes = orderTotal != null && Number(r.acc) >= orderTotal;
      const concept: CashConcept = completes ? (first ? 'TOTAL' : 'SALDO') : first ? 'SENA' : 'A_CUENTA';

      const d = dayOf(r.day);
      d.amount += amount;
      d.count += 1;
      d.byMethod[method] += amount;
      d.payments.push({
        id: r.id,
        amount,
        method,
        concept,
        note: r.note && !AUTO_NOTES.has(r.note) ? r.note : null,
        paidAt: r.paid_at,
        user: r.user_name,
        order: {
          id: r.order_id,
          ref: pad(Number(r.number)),
          customerName: r.customer_name,
          title: r.title,
          total: orderTotal,
          balance: Math.max((orderTotal ?? 0) - Number(r.paid), 0),
          status: r.status,
        },
      });
      total.amount += amount;
      total.count += 1;
      total.byMethod[method] += amount;
    }

    for (const r of outRows.rows.slice(0, MAX_ROWS)) {
      const method = asMethod(r.method);
      const amount = Number(r.amount);
      const d = dayOf(r.day);
      d.out += amount;
      d.outflows.push({ id: r.id, amount, method, note: r.description, createdAt: r.created_at, user: r.user_name, supplier: { id: r.supplier_id, name: r.supplier_name } });
      out.amount += amount;
      out.count += 1;
      out.byMethod[method] += amount;
    }

    const q = quick.rows[0];
    const oq = outQuick.rows[0];
    return {
      from,
      to,
      today,
      quick: {
        today: Number(q?.today ?? 0),
        week: Number(q?.week ?? 0),
        month: Number(q?.month ?? 0),
        outToday: Number(oq?.today ?? 0),
        outWeek: Number(oq?.week ?? 0),
        outMonth: Number(oq?.month ?? 0),
        weekFrom,
        monthFrom,
      },
      total,
      out,
      // Del día más nuevo al más viejo (un día puede tener sólo entradas, sólo salidas o las dos)
      days: [...days.values()].sort((a, b) => b.day.localeCompare(a.day)),
      truncated,
    };
  }

  /** La misma cuenta en un Excel: una hoja con el total de cada día y otra con cobro por cobro */
  async xlsx(input: { from?: string; to?: string } = {}) {
    const [report, info] = await Promise.all([this.report(input), this.business.getSetting<BusinessInfo | null>('business', null)]);
    return {
      name: report.from === report.to ? `caja-${report.from}.xlsx` : `caja-${report.from}-a-${report.to}.xlsx`,
      buffer: await buildCashXlsx(report, info?.name || 'Martino Gráfica'),
    };
  }
}
