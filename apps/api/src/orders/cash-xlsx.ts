import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { PAYMENT_METHODS, PaymentMethod } from './dto/order.dto';
import { CASH_CONCEPT_LABEL, type CashReport } from './cash.service';

/** Lo que usamos de `write-excel-file`, declarado acá para que compilar no dependa de tener el paquete instalado */
type CellObject = Record<string, unknown>;
type Row = (CellObject | string | number | null)[];
type Sheet = { data: Row[]; sheet: string; orientation?: 'landscape' | 'portrait'; stickyRowsCount?: number; columns?: { width: number }[] };
type Writer = (sheets: Sheet[], options?: Record<string, unknown>) => { toBuffer(): Promise<Buffer> };

const XLSX_LIB = 'write-excel-file/node';

/** Carga perezosa: el generador sólo ocupa memoria cuando alguien descarga. Si falta el paquete, la caja sigue andando y sólo falla la descarga. */
async function loadWriter(): Promise<Writer> {
  try {
    return ((await import(XLSX_LIB)) as { default: Writer }).default;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw err;
    new Logger('Caja').error('Falta el paquete write-excel-file: correr `npm ci` en el servidor');
    throw new ServiceUnavailableException('El Excel todavía no está disponible. La caja se puede ver igual en pantalla.');
  }
}

const METHOD_TITLE: Record<PaymentMethod, string> = { EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia', MERCADO_PAGO: 'Mercado Pago', TARJETA: 'Tarjeta', OTRO: 'Otro' };
const STATUS_TITLE: Record<string, string> = { TO_CONFIRM: 'A confirmar', PENDING: 'Por hacer', IN_PROGRESS: 'En producción', READY: 'Listo', DELIVERED: 'Entregado', CANCELLED: 'Cancelado' };

const INK = '#000000';
const LIME = '#C6F800';
const LINER = '#EEF1F3';
const MONEY = '"$" #,##0;-"$" #,##0;"–"';
const DAY = 'dd/mm/yyyy';

/** Fecha "de calendario" para Excel: el día tal cual, sin corrimientos por zona horaria */
const asDate = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const dmy = (ymd: string) => ymd.split('-').reverse().join('/');
/** Hora del taller (UTC-3 fijo) a partir del ISO en UTC */
const hhmm = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600_000).toISOString().slice(11, 16);

const head = (value: string, align: 'left' | 'right' = 'left'): CellObject => ({ value, fontWeight: 'bold', backgroundColor: INK, textColor: LIME, align, height: 22, alignVertical: 'center' });
const money = (value: number, extra: Partial<CellObject> = {}): CellObject => ({ value, type: Number, format: MONEY, align: 'right', ...extra } as CellObject);
const totalStyle: Partial<CellObject> = { fontWeight: 'bold', backgroundColor: LINER, topBorderStyle: 'thin', topBorderColor: INK };

/** Arma el Excel de la caja. Los totales van como números (no fórmulas) para que también se vean en la vista previa del celular. */
export async function buildCashXlsx(report: CashReport, businessName: string): Promise<Buffer> {
  const writeExcelFile = await loadWriter();
  const range = report.from === report.to ? `Día ${dmy(report.from)}` : `Del ${dmy(report.from)} al ${dmy(report.to)}`;
  const days = [...report.days].reverse(); // en la planilla, del más viejo al más nuevo
  const cols = PAYMENT_METHODS.length + 5;
  const outTotal = report.out?.amount ?? 0;

  const byDay: Row[] = [
    [{ value: `Caja · ${businessName}`, fontWeight: 'bold', fontSize: 14, columnSpan: cols }, ...Array(cols - 1).fill(null)],
    [{ value: `${range} · entró: señas y cobros de los pedidos · salió: pagos a proveedores`, textColor: '#555C63', columnSpan: cols }, ...Array(cols - 1).fill(null)],
    [],
    [head('Día'), ...PAYMENT_METHODS.map((m) => head(METHOD_TITLE[m], 'right')), head('Entró', 'right'), head('Pagos a proveedores', 'right'), head('Quedó', 'right'), head('Cobros', 'right')],
    ...days.map((d): Row => [
      { value: asDate(d.day), type: Date, format: DAY, align: 'left' },
      ...PAYMENT_METHODS.map((m) => money(d.byMethod[m])),
      money(d.amount, { fontWeight: 'bold' }),
      money(d.out ?? 0, { textColor: '#912018' }),
      money(d.amount - (d.out ?? 0), { fontWeight: 'bold' }),
      { value: d.count, type: Number, align: 'right' },
    ]),
    [
      { value: 'Total', ...totalStyle },
      ...PAYMENT_METHODS.map((m) => money(report.total.byMethod[m], totalStyle)),
      money(report.total.amount, totalStyle),
      money(outTotal, { ...totalStyle, textColor: '#912018' }),
      money(report.total.amount - outTotal, totalStyle),
      { value: report.total.count, type: Number, align: 'right', ...totalStyle },
    ],
  ];
  if (!days.length) byDay.splice(4, 0, [{ value: 'No hubo movimientos en estas fechas', textColor: '#555C63', columnSpan: cols }, ...Array(cols - 1).fill(null)]);

  const detail: Row[] = [
    ['Día', 'Hora', 'Pedido', 'Cliente', 'Trabajo', 'Concepto', 'Medio de pago', 'Importe', 'Total del pedido', 'Resta cobrar', 'Estado del pedido', 'Nota', 'Lo cargó'].map((t, i) => head(t, i >= 7 && i <= 9 ? 'right' : 'left')),
    ...days.flatMap((d) =>
      [...d.payments].reverse().map((p): Row => [
        { value: asDate(d.day), type: Date, format: DAY, align: 'left' },
        hhmm(p.paidAt),
        p.order.ref,
        p.order.customerName,
        p.order.title || null,
        CASH_CONCEPT_LABEL[p.concept],
        METHOD_TITLE[p.method],
        money(p.amount, { fontWeight: 'bold' }),
        p.order.total == null ? null : money(p.order.total),
        p.order.total == null ? null : money(p.order.balance),
        STATUS_TITLE[p.order.status] ?? p.order.status,
        p.note,
        p.user,
      ]),
    ),
  ];

  const outflows: Row[] = [
    ['Día', 'Proveedor', 'Nota', 'Medio de pago', 'Importe', 'Lo cargó'].map((t, i) => head(t, i === 4 ? 'right' : 'left')),
    ...days.flatMap((d) =>
      [...(d.outflows ?? [])].reverse().map((o): Row => [
        { value: asDate(d.day), type: Date, format: DAY, align: 'left' },
        o.supplier.name,
        o.note,
        METHOD_TITLE[o.method],
        money(o.amount, { fontWeight: 'bold' }),
        o.user,
      ]),
    ),
  ];

  const sheets: Sheet[] = [
    { data: byDay, sheet: 'Por día', orientation: 'landscape', stickyRowsCount: 4, columns: [{ width: 14 }, ...PAYMENT_METHODS.map(() => ({ width: 16 })), { width: 16 }, { width: 20 }, { width: 16 }, { width: 9 }] },
    { data: detail, sheet: 'Cobro por cobro', orientation: 'landscape', stickyRowsCount: 1, columns: [14, 8, 10, 26, 30, 15, 16, 14, 16, 14, 18, 30, 20].map((width) => ({ width })) },
    { data: outflows, sheet: 'Pagos a proveedores', orientation: 'landscape', stickyRowsCount: 1, columns: [14, 26, 34, 16, 14, 20].map((width) => ({ width })) },
  ];
  return writeExcelFile(sheets, { fontFamily: 'Calibri', fontSize: 11 }).toBuffer();
}
