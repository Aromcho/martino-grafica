'use client';

import Link from 'next/link';
import { ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { BalanceBadge, EntryDrawer, SupplierDrawer } from '@/components/admin/suppliers/forms';
import { Btn, EmptyState, LoadingBlock, PageHeader } from '@/components/admin/ui';
import { useAdminQuery } from '@/lib/admin';
import { cn } from '@/lib/cn';
import { formatDate, money, plural } from '@/lib/format';
import type { SupplierEntryKind, SupplierList, SupplierSummary } from '@/lib/types';

const cash = (n: number) => money(n) || '$0';
const monthName = (ym: string) => formatDate(`${ym}-01`, { month: 'long' });

function Stat({ label, value, sub, dark, href }: { label: string; value: number | undefined; sub: string; dark?: boolean; href?: string }) {
  const text = value === undefined ? '–' : cash(value);
  const body = (
    <>
      <span className={cn('block truncate text-sm', dark ? 'text-smoke' : 'text-slate')}>{label}</span>
      <span className={cn('tabular display mt-1.5 block truncate leading-none', text.length > 10 ? 'text-[1.3rem] sm:text-[1.6rem]' : 'text-[1.6rem] sm:text-[2.1rem]', dark && 'text-lime')}>{text}</span>
      <span className={cn('mt-2 block truncate text-xs', dark ? 'text-smoke' : 'text-slate', href && 'font-bold underline underline-offset-4')}>{sub}</span>
    </>
  );
  const cls = cn('block min-w-0 rounded-md p-3.5 ring-1 sm:p-5', dark ? 'bg-ink text-white ring-ink' : 'bg-white text-ink ring-black/8', href && 'transition-shadow hover:shadow-md');
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function Row({ s, onEntry }: { s: SupplierSummary; onEntry: (kind: SupplierEntryKind) => void }) {
  return (
    <li className={cn('flex flex-col rounded-md bg-white ring-1 ring-black/8 transition-shadow hover:shadow-md sm:flex-row sm:items-center', s.archived && 'opacity-70')}>
      <Link href={`/admin/proveedores/${s.id}`} className="flex min-w-0 flex-1 items-center gap-3 px-3.5 pb-2 pt-3 sm:py-3 sm:pl-4 sm:pr-2">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[1.02rem] font-extrabold">{s.name}</span>
          <span className="mt-0.5 block truncate text-xs text-slate">
            {s.lastDay ? `Último movimiento: ${formatDate(s.lastDay, { weekday: 'short', day: 'numeric', month: 'short' })}` : 'Sin compras ni pagos anotados'}
            {s.notes ? ` · ${s.notes}` : ''}
          </span>
          {(s.monthPurchased > 0 || s.monthPaid > 0) && (
            <span className="tabular mt-1 flex flex-wrap gap-x-3 text-xs text-slate">
              {s.monthPurchased > 0 && (
                <span>
                  Compras del mes <b className="text-ink">{cash(s.monthPurchased)}</b>
                </span>
              )}
              {s.monthPaid > 0 && (
                <span>
                  Pagado <b className="text-ink">{cash(s.monthPaid)}</b>
                </span>
              )}
            </span>
          )}
        </span>
        <BalanceBadge balance={s.balance} className="tabular text-[0.8rem] max-sm:hidden" />
        <ChevronRight className="size-5 shrink-0 text-slate max-sm:hidden" aria-hidden="true" />
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 pb-3 sm:flex-nowrap sm:py-2 sm:pl-0 sm:pr-3">
        <BalanceBadge balance={s.balance} className="tabular text-[0.8rem] sm:hidden" />
        {!s.archived && (
          <span className="ml-auto flex gap-1.5">
            <Btn size="sm" variant="outline" onClick={() => onEntry('PURCHASE')} aria-label={`Anotar compra a ${s.name}`}>
              <Plus className="size-4" /> Compra
            </Btn>
            <Btn size="sm" variant="lime" onClick={() => onEntry('PAYMENT')} aria-label={`Anotar pago a ${s.name}`}>
              <Minus className="size-4" /> Pago
            </Btn>
          </span>
        )}
      </div>
    </li>
  );
}

export default function Page() {
  const { data, isLoading, isError, error } = useAdminQuery<SupplierList>(['suppliers'], '/admin/suppliers');
  const [creating, setCreating] = useState(false);
  const [entry, setEntry] = useState<{ kind: SupplierEntryKind; supplier: SupplierSummary | null } | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const active = data?.items.filter((s) => !s.archived) ?? [];
  const archived = data?.items.filter((s) => s.archived) ?? [];
  const owing = data?.items.filter((s) => s.balance > 0).length ?? 0;
  const t = data?.totals;

  return (
    <>
      <PageHeader
        title="Proveedores"
        text="Lo que se les compra, lo que se les pagó y lo que se les debe. Los pagos salen de la caja el día que se hicieron."
        actions={
          <>
            {active.length > 0 && (
              <Btn variant="outline" onClick={() => setEntry({ kind: 'PURCHASE', supplier: null })}>
                <Plus className="size-4" /> Anotar movimiento
              </Btn>
            )}
            <Btn variant="lime" onClick={() => setCreating(true)}>
              <Plus className="size-4" strokeWidth={3} /> Proveedor
            </Btn>
          </>
        }
      />

      {isLoading ? (
        <LoadingBlock />
      ) : isError || !data ? (
        <EmptyState title="No se pudieron cargar los proveedores" text={error instanceof Error ? error.message : 'Probá de nuevo en unos segundos.'} />
      ) : data.items.length === 0 ? (
        <EmptyState
          title="Todavía no hay proveedores"
          text="Agregá a quién le compran (vinilos, lonas, tintas…) y anotá cada compra y cada pago. El panel lleva la cuenta de lo que se le debe."
          action={
            <Btn variant="lime" onClick={() => setCreating(true)}>
              <Plus className="size-4" strokeWidth={3} /> Agregar el primero
            </Btn>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
            <div className="max-sm:col-span-2">
              <Stat dark label="Les debemos" value={t?.owed} sub={owing ? `A ${plural(owing, 'proveedor', 'proveedores')}` : 'Están todos al día'} />
            </div>
            <Stat label={`Compras de ${monthName(t!.month)}`} value={t?.monthPurchased} sub="Lo que se compró este mes" />
            <Stat label={`Pagado en ${monthName(t!.month)}`} value={t?.monthPaid} sub="Ver en la caja" href="/admin/caja" />
          </div>
          {t && t.inFavor > 0 && <p className="tabular mt-2 text-sm text-slate">A favor del taller: {cash(t.inFavor)} (se les pagó de más o por adelantado).</p>}

          <ul className="mt-5 space-y-2">
            {active.map((s) => (
              <Row key={s.id} s={s} onEntry={(kind) => setEntry({ kind, supplier: s })} />
            ))}
          </ul>

          {archived.length > 0 && (
            <div className="mt-6">
              <button type="button" onClick={() => setShowArchived((v) => !v)} aria-expanded={showArchived} className="flex items-center gap-1.5 text-sm font-bold text-slate hover:text-ink">
                <ChevronDown className={cn('size-4 transition-transform', showArchived && 'rotate-180')} /> Archivados ({archived.length})
              </button>
              {showArchived && (
                <ul className="mt-2 space-y-2">
                  {archived.map((s) => (
                    <Row key={s.id} s={s} onEntry={(kind) => setEntry({ kind, supplier: s })} />
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}

      <SupplierDrawer open={creating} onClose={() => setCreating(false)} />
      <EntryDrawer open={!!entry} onClose={() => setEntry(null)} kind={entry?.kind ?? 'PURCHASE'} supplier={entry?.supplier} suppliers={data?.items} />
    </>
  );
}
