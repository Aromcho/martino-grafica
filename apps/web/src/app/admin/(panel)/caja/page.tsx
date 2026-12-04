'use client';

import Link from 'next/link';
import { ChevronDown, Download } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { EmptyState, Input, LoadingBlock, PageHeader, SegmentedTabs } from '@/components/admin/ui';
import { useAdminQuery } from '@/lib/admin';
import { cn } from '@/lib/cn';
import { formatDate, money, plural } from '@/lib/format';
import { CASH_CONCEPT_LABEL, methodLabel, PAYMENT_METHODS, todayYmd } from '@/lib/orders';
import type { CashByMethod, CashConcept, CashDay, CashReport, OrderSummary, SupplierList } from '@/lib/types';

type Preset = 'today' | 'week' | 'month' | 'last' | 'custom';

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Lunes de la semana de ese día */
const weekStart = (ymd: string) => addDays(ymd, -((new Date(`${ymd}T12:00:00Z`).getUTCDay() + 6) % 7));
const monthStart = (ymd: string) => `${ymd.slice(0, 7)}-01`;

function rangeOf(preset: Exclude<Preset, 'custom'>, today: string): { from: string; to: string } {
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'week':
      return { from: weekStart(today), to: today };
    case 'month':
      return { from: monthStart(today), to: today };
    case 'last': {
      const end = addDays(monthStart(today), -1);
      return { from: monthStart(end), to: end };
    }
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const dayTitle = (ymd: string) => cap(formatDate(ymd, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', ''));
const shortDay = (ymd: string) => formatDate(ymd, { day: 'numeric', month: 'short' });
const hour = (iso: string) => formatDate(iso, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const cash = (n: number) => money(n) || '$0';
/** Con signo adelante: −$370.000 */
const signed = (n: number) => (n < 0 ? `−${cash(-n)}` : cash(n));

const CONCEPT_STYLE: Record<CashConcept, string> = {
  SENA: 'bg-[#fff3d6] text-[#7a5200]',
  A_CUENTA: 'bg-liner text-slate',
  SALDO: 'bg-[#dcf5e6] text-[#145c33]',
  TOTAL: 'bg-[#dcf5e6] text-[#145c33]',
};

/** Columnas de la planilla: día, un medio de pago por columna y el total */
const GRID = 'lg:grid lg:grid-cols-[minmax(13.5rem,1.6fr)_repeat(5,minmax(0,1fr))_minmax(0,1.1fr)_2rem] lg:items-center lg:gap-x-3';

function Methods({ by, className }: { by: CashByMethod; className?: string }) {
  const used = PAYMENT_METHODS.filter((m) => by[m.value] > 0);
  if (!used.length) return null;
  return (
    <span className={cn('tabular flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate', className)}>
      {used.map((m) => (
        <span key={m.value}>
          {m.label} <b className="font-bold text-ink">{cash(by[m.value])}</b>
        </span>
      ))}
    </span>
  );
}

function Quick({ label, value, out, sub, active, onClick, dark, className }: { label: string; value: number | undefined; out?: number; sub: string; active: boolean; onClick: () => void; dark?: boolean; className?: string }) {
  const text = value === undefined ? '–' : cash(value);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn('flex min-w-0 flex-col items-start rounded-md p-3.5 text-left ring-1 transition-shadow hover:shadow-md sm:p-5', dark ? 'bg-ink text-white ring-ink' : 'bg-white text-ink ring-black/8', active && (dark ? 'ring-2 ring-lime ring-offset-2 ring-offset-liner' : 'ring-2 ring-ink'), className)}
    >
      <span className={cn('block truncate text-sm', dark ? 'text-smoke' : 'text-slate')}>{label}</span>
      <span className={cn('tabular display mt-1.5 flex h-[2.1rem] max-w-full items-center leading-none', text.length > 10 ? 'text-[0.95rem] sm:text-[1.25rem] lg:text-[1.6rem]' : text.length > 8 ? 'text-[1.1rem] sm:text-[1.4rem] lg:text-[1.8rem]' : 'text-[1.35rem] sm:text-[1.6rem] lg:text-[2.1rem]', dark && 'text-lime')}>{text}</span>
      <span className={cn('mt-2 block max-w-full truncate text-xs', dark ? 'text-smoke' : 'text-slate')}>{sub}</span>
      {!!out && <span className={cn('tabular mt-1 block max-w-full truncate text-xs font-bold', dark ? 'text-[#ffb4ab]' : 'text-[#912018]')}>Salió {cash(out)}</span>}
    </button>
  );
}

function DayRow({ d, today, open, onToggle }: { d: CashDay; today: string; open: boolean; onToggle: () => void }) {
  return (
    <li className="rounded-md bg-white ring-1 ring-black/8">
      <button type="button" onClick={onToggle} aria-expanded={open} className={cn('flex w-full items-center gap-3 px-3.5 py-3 text-left sm:px-4', GRID)}>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-bold">{dayTitle(d.day)}</span>
            {d.day === today && <span className="rounded bg-ink px-1.5 py-0.5 text-[0.68rem] font-bold leading-4 text-lime">Hoy</span>}
          </span>
          <span className="mt-0.5 block text-xs text-slate lg:hidden">{d.count ? plural(d.count, 'cobro', 'cobros') : 'Sin cobros'}</span>
          <Methods by={d.byMethod} className="mt-1 lg:hidden" />
          {d.out > 0 && (
            <span className="tabular mt-1 block text-xs text-[#912018]">
              Salió <b>{cash(d.out)}</b> a proveedores · Quedó <b className="whitespace-nowrap">{signed(d.amount - d.out)}</b>
            </span>
          )}
        </span>
        {PAYMENT_METHODS.map((m) => (
          <span key={m.value} className={cn('tabular text-right text-sm max-lg:hidden', d.byMethod[m.value] ? 'text-ink' : 'text-slate/50')}>
            {d.byMethod[m.value] ? cash(d.byMethod[m.value]) : '–'}
          </span>
        ))}
        <span className="tabular shrink-0 text-right text-[1.05rem] font-extrabold">{cash(d.amount)}</span>
        <ChevronDown className={cn('size-5 shrink-0 text-slate transition-transform lg:justify-self-end', open && 'rotate-180')} aria-hidden="true" />
      </button>

      {open && (
        <ul className="border-t border-black/8">
          {d.payments.map((p) => (
            <li key={p.id} className="border-b border-black/6 last:border-b-0">
              <Link href={`/admin/pedidos/${p.order.id}#cobros`} className="flex items-start gap-3 px-3.5 py-2.5 transition-colors hover:bg-liner/70 sm:px-4">
                <span className="tabular w-11 shrink-0 pt-0.5 text-xs font-semibold text-slate">{hour(p.paidAt)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="tabular text-xs font-bold text-slate">{p.order.ref}</span>
                    <span className="truncate font-bold">{p.order.customerName}</span>
                    <span className={cn('rounded px-1.5 py-0.5 text-[0.7rem] font-bold leading-4', CONCEPT_STYLE[p.concept])}>{CASH_CONCEPT_LABEL[p.concept]}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-sm text-ink/80">
                    {p.order.title || 'Sin descripción'}
                    {p.note ? ` · ${p.note}` : ''}
                  </span>
                  <span className="tabular mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate">
                    <span>{methodLabel(p.method)}</span>
                    {p.order.status !== 'CANCELLED' && p.order.balance > 0 && <span className="font-bold text-[#912018]">Resta {cash(p.order.balance)}</span>}
                    {p.user && <span>Lo cargó {p.user}</span>}
                  </span>
                </span>
                <span className="tabular shrink-0 pt-0.5 text-right font-extrabold">{cash(p.amount)}</span>
              </Link>
            </li>
          ))}
          {d.outflows.map((o) => (
            <li key={o.id} className="border-b border-black/6 last:border-b-0">
              <Link href={`/admin/proveedores/${o.supplier.id}`} className="flex items-start gap-3 px-3.5 py-2.5 transition-colors hover:bg-liner/70 sm:px-4">
                <span className="w-11 shrink-0 pt-0.5 text-xs font-semibold text-slate">Salió</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate font-bold">{o.supplier.name}</span>
                    <span className="rounded bg-[#fde8e6] px-1.5 py-0.5 text-[0.7rem] font-bold leading-4 text-[#912018]">Pago a proveedor</span>
                  </span>
                  {o.note && <span className="mt-0.5 block truncate text-sm text-ink/80">{o.note}</span>}
                  <span className="tabular mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate">
                    <span>{methodLabel(o.method)}</span>
                    {o.user && <span>Lo cargó {o.user}</span>}
                  </span>
                </span>
                <span className="tabular shrink-0 pt-0.5 text-right font-extrabold text-[#912018]">−{cash(o.amount)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function Page() {
  const [today, setToday] = useState(() => todayYmd());
  const [preset, setPreset] = useState<Preset>('month');
  const [custom, setCustom] = useState(() => rangeOf('week', todayYmd()));
  const [open, setOpen] = useState<Record<string, boolean>>({});

  // Si el panel queda abierto de un día para el otro, "hoy" se actualiza solo
  useEffect(() => {
    const id = setInterval(() => setToday(todayYmd()), 60_000);
    return () => clearInterval(id);
  }, []);

  const range = useMemo(() => (preset === 'custom' ? (custom.from <= custom.to ? custom : { from: custom.to, to: custom.from }) : rangeOf(preset, today)), [preset, custom, today]);
  const valid = !!range.from && !!range.to;
  const qs = `from=${range.from}&to=${range.to}`;
  // La clave empieza con "orders": al cobrar o anular un cobro en un pedido, la caja se actualiza sola
  const report = useAdminQuery<CashReport>(['orders', 'cash', range.from, range.to], `/admin/cash?${qs}`, { enabled: valid, refetchInterval: 60_000 });
  const summary = useAdminQuery<OrderSummary>(['orders', 'summary'], '/admin/orders/summary', { refetchInterval: 60_000 });
  const suppliers = useAdminQuery<SupplierList>(['suppliers'], '/admin/suppliers');
  const supplierDebt = suppliers.data?.totals.owed ?? 0;
  const r = report.data;
  const owed = summary.data?.unpaid;

  const pick = (p: Preset) => {
    if (p === 'custom' && preset !== 'custom') setCustom(range);
    setOpen({});
    setPreset(p);
  };
  // Abierto por defecto: el día más nuevo (o el único)
  const isOpen = (d: CashDay, i: number) => open[d.day] ?? i === 0;
  const single = range.from === range.to;
  const rangeLabel = single ? dayTitle(range.from) : `Del ${shortDay(range.from)} al ${shortDay(range.to)}`;

  return (
    <>
      <PageHeader
        title="Caja"
        text="La plata que entró y la que salió, día por día: las señas y los cobros de cada pedido, y los pagos a proveedores."
        actions={
          <a
            href={valid ? `/api/admin/cash.xlsx?${qs}` : undefined}
            download
            className={cn('inline-flex h-12 shrink-0 items-center gap-2 rounded-lg bg-white px-4.5 text-[0.95rem] font-bold text-ink ring-1 ring-black/15 transition-shadow hover:ring-black/40', (!r || r.total.count + r.out.count === 0) && 'pointer-events-none opacity-50')}
            aria-disabled={!r || r.total.count + r.out.count === 0}
          >
            <Download className="size-5" /> Descargar Excel
          </a>
        }
      />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        <Quick dark className="max-sm:col-span-2" label="Hoy" value={r?.quick.today} out={r?.quick.outToday} sub={dayTitle(today)} active={preset === 'today'} onClick={() => pick('today')} />
        <Quick label="Esta semana" value={r?.quick.week} out={r?.quick.outWeek} sub={`Desde el ${shortDay(weekStart(today))}`} active={preset === 'week'} onClick={() => pick('week')} />
        <Quick label="Este mes" value={r?.quick.month} out={r?.quick.outMonth} sub={cap(formatDate(today, { month: 'long', year: 'numeric' }))} active={preset === 'month'} onClick={() => pick('month')} />
      </div>

      {owed && owed.count > 0 && (
        <Link href="/admin/pedidos?ver=unpaid" className="tabular mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md bg-[#fde8e6] px-3.5 py-2.5 text-sm text-[#912018] transition-shadow hover:shadow-md sm:px-4">
          <span>
            Falta cobrar <b>{cash(owed.amount)}</b> en {plural(owed.count, 'pedido', 'pedidos')}
          </span>
          <span className="font-bold underline underline-offset-4">Ver quién debe</span>
        </Link>
      )}
      {supplierDebt > 0 && (
        <Link href="/admin/proveedores" className="tabular mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md bg-white px-3.5 py-2.5 text-sm text-ink ring-1 ring-black/8 transition-shadow hover:shadow-md sm:px-4">
          <span>
            Se les debe <b>{cash(supplierDebt)}</b> a proveedores
          </span>
          <span className="font-bold underline underline-offset-4">Ver proveedores</span>
        </Link>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <SegmentedTabs
          value={preset}
          onChange={pick}
          options={[
            { value: 'today', label: 'Hoy' },
            { value: 'week', label: 'Esta semana' },
            { value: 'month', label: 'Este mes' },
            { value: 'last', label: 'Mes pasado' },
            { value: 'custom', label: 'Otras fechas' },
          ]}
          className="-mx-4 max-w-[100vw] px-4 sm:mx-0 sm:px-0"
        />
        {preset === 'custom' && (
          <div className="grid w-full grid-cols-2 gap-2 text-sm sm:flex sm:w-auto sm:items-center">
            <label className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
              <span className="font-semibold">Desde</span>
              <Input type="date" value={custom.from} max={today} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} className="h-10 w-full sm:w-auto" />
            </label>
            <label className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
              <span className="font-semibold">Hasta</span>
              <Input type="date" value={custom.to} max={today} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} className="h-10 w-full sm:w-auto" />
            </label>
          </div>
        )}
      </div>

      <div className="mt-4">
        {report.isLoading || !r ? (
          report.isError ? (
            <EmptyState title="No se pudo cargar la caja" text={report.error instanceof Error ? report.error.message : 'Probá de nuevo en unos segundos.'} />
          ) : (
            <LoadingBlock />
          )
        ) : r.days.length === 0 ? (
          <EmptyState title={single ? 'Ese día no hubo movimientos' : 'No hubo movimientos en estas fechas'} text="Las señas y los cobros se anotan en cada pedido, y los pagos a proveedores en Proveedores. Apenas cargues uno, aparece acá." />
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 rounded-md bg-liner-deep/70 px-3.5 py-3 sm:px-4">
              <div className="min-w-0">
                <p className="text-sm text-slate">
                  {rangeLabel} · entró en {plural(r.total.count, 'cobro', 'cobros')}
                </p>
                <Methods by={r.total.byMethod} className="mt-1 text-sm lg:hidden" />
                {r.out.amount > 0 && (
                  <p className="tabular mt-1 text-sm text-[#912018]">
                    Salió <b>{cash(r.out.amount)}</b> en {plural(r.out.count, 'pago', 'pagos')} a proveedores · Quedó <b className="whitespace-nowrap">{signed(r.total.amount - r.out.amount)}</b>
                  </p>
                )}
              </div>
              <p className="tabular display text-[1.7rem] leading-none sm:text-[2rem]">{cash(r.total.amount)}</p>
            </div>

            <div className={cn('mb-1.5 px-4 text-xs font-bold text-slate max-lg:hidden', GRID)} aria-hidden="true">
              <span>Día</span>
              {PAYMENT_METHODS.map((m) => (
                <span key={m.value} className="text-right">
                  {m.label}
                </span>
              ))}
              <span className="text-right">Total del día</span>
              <span />
            </div>

            <ul className="space-y-2">
              {r.days.map((d, i) => (
                <DayRow key={d.day} d={d} today={r.today} open={isOpen(d, i)} onToggle={() => setOpen((o) => ({ ...o, [d.day]: !isOpen(d, i) }))} />
              ))}
            </ul>

            {r.days.length > 1 && (
              <div className={cn('tabular mt-2 flex items-center gap-3 rounded-md bg-ink px-3.5 py-3 text-white sm:px-4', GRID)}>
                <span className="flex-1 font-bold">Total</span>
                {PAYMENT_METHODS.map((m) => (
                  <span key={m.value} className={cn('text-right text-sm max-lg:hidden', r.total.byMethod[m.value] ? 'text-white' : 'text-white/40')}>
                    {r.total.byMethod[m.value] ? cash(r.total.byMethod[m.value]) : '–'}
                  </span>
                ))}
                <span className="text-right text-[1.05rem] font-extrabold text-lime">{cash(r.total.amount)}</span>
                <span className="max-lg:hidden" />
                {r.out.amount > 0 && <span className="col-span-full text-right text-sm text-[#ffb4ab] max-lg:hidden">Salió {cash(r.out.amount)} · Quedó {signed(r.total.amount - r.out.amount)}</span>}
              </div>
            )}
            {r.truncated && <p className="mt-3 text-sm text-slate">Hay más cobros de los que entran en pantalla. Achicá las fechas o descargá el Excel de un rango más corto.</p>}
          </>
        )}
      </div>
    </>
  );
}
