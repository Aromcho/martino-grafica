'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ChevronLeft, Minus, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { EntryDrawer, SUPPLIER_KEYS, SupplierDrawer } from '@/components/admin/suppliers/forms';
import { Btn, Card, DeleteButton, EmptyState, LoadingBlock, PageHeader } from '@/components/admin/ui';
import { WhatsAppIcon } from '@/components/ui/icons';
import { useAdminMutation, useAdminQuery } from '@/lib/admin';
import { cn } from '@/lib/cn';
import { formatDate, money, plural, waLink } from '@/lib/format';
import { methodLabel } from '@/lib/orders';
import type { SupplierDetail, SupplierEntryKind } from '@/lib/types';

const cash = (n: number) => money(n) || '$0';
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const dayLabel = (ymd: string) => cap(formatDate(ymd, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ''));

export default function SupplierPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: s, isLoading, isError } = useAdminQuery<SupplierDetail>(['supplier', id], `/admin/suppliers/${id}`);
  const [editing, setEditing] = useState(false);
  const [entry, setEntry] = useState<SupplierEntryKind | null>(null);
  const remove = useAdminMutation<string, SupplierDetail>({
    method: 'DELETE',
    path: (entryId) => `/admin/suppliers/${id}/entries/${entryId}`,
    invalidate: [...SUPPLIER_KEYS, ['supplier', id]],
    success: 'Movimiento borrado',
  });

  const back = (
    <Link href="/admin/proveedores" className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-slate hover:text-ink">
      <ChevronLeft className="size-4" /> Proveedores
    </Link>
  );

  if (isLoading) return <LoadingBlock />;
  if (isError || !s) return <EmptyState title="No encontramos este proveedor" text="Puede que lo hayan borrado." action={<Btn onClick={() => router.push('/admin/proveedores')}>Volver a proveedores</Btn>} />;

  const owe = s.balance > 0;
  return (
    <>
      <PageHeader
        back={back}
        title={s.name}
        text={[s.archived ? 'Archivado' : null, s.notes].filter(Boolean).join(' · ') || undefined}
        actions={
          <>
            {s.phone && (
              <a href={waLink(s.phone)} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-2 rounded-lg bg-white px-4 text-[0.95rem] font-bold text-ink ring-1 ring-black/15 hover:ring-black/40">
                <WhatsAppIcon className="size-5" /> Escribirle
              </a>
            )}
            <Btn variant="outline" onClick={() => setEditing(true)}>
              <Pencil className="size-4" /> Editar
            </Btn>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-start">
        <Card>
          <div className={cn('rounded-md px-4 py-4', owe ? 'bg-[#fde8e6] text-[#912018]' : 'bg-[#dcf5e6] text-[#145c33]')}>
            <p className="text-sm font-semibold opacity-80">{owe ? 'Le debemos' : s.balance < 0 ? 'A favor del taller' : 'Cuenta'}</p>
            <p className="tabular display mt-1 text-[2.2rem] leading-none">{s.balance === 0 ? 'Al día' : cash(Math.abs(s.balance))}</p>
          </div>
          <dl className="tabular mt-3 grid grid-cols-2 gap-2 text-center">
            <div className="rounded bg-liner px-2 py-2.5">
              <dt className="text-xs text-slate">Se le compró</dt>
              <dd className="mt-0.5 font-extrabold">{cash(s.purchased)}</dd>
            </div>
            <div className="rounded bg-liner px-2 py-2.5">
              <dt className="text-xs text-slate">Se le pagó</dt>
              <dd className="mt-0.5 font-extrabold">{cash(s.paid)}</dd>
            </div>
          </dl>
          {!s.archived && (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Btn onClick={() => setEntry('PURCHASE')}>
                <Plus className="size-4" strokeWidth={3} /> Compra
              </Btn>
              <Btn variant="lime" onClick={() => setEntry('PAYMENT')}>
                <Minus className="size-4" strokeWidth={3} /> Pago
              </Btn>
            </div>
          )}
        </Card>

        <Card title={`Movimientos${s.items.length ? ` (${s.items.length})` : ''}`}>
          {s.items.length === 0 ? (
            <p className="text-sm text-slate">Todavía no hay compras ni pagos anotados. Empezá por lo que se le debe hoy: anotalo como una compra.</p>
          ) : (
            <ul className="-my-1 divide-y divide-black/8">
              {s.items.map((e) => {
                const purchase = e.kind === 'PURCHASE';
                return (
                  <li key={e.id} className="flex items-center gap-3 py-2.5">
                    <span className="tabular w-[4.6rem] shrink-0 text-xs font-semibold text-slate max-sm:hidden">{dayLabel(e.day)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className={cn('rounded px-1.5 py-0.5 text-[0.7rem] font-bold leading-4', purchase ? 'bg-liner text-ink' : 'bg-[#dcf5e6] text-[#145c33]')}>{purchase ? 'Compra' : 'Pago'}</span>
                        <span className="truncate text-sm font-semibold">{purchase ? e.description : [methodLabel(e.method ?? 'EFECTIVO'), e.description].filter(Boolean).join(' · ')}</span>
                      </span>
                      <span className="tabular mt-0.5 block text-xs text-slate">
                        <span className="font-semibold sm:hidden">{dayLabel(e.day)} · </span>
                        {e.balanceAfter > 0 ? `Quedó debiendo ${cash(e.balanceAfter)}` : e.balanceAfter < 0 ? `Quedó a favor ${cash(-e.balanceAfter)}` : 'Quedó al día'}
                        {e.user ? ` · ${e.user}` : ''}
                      </span>
                    </span>
                    <span className={cn('tabular shrink-0 text-right font-extrabold', purchase ? 'text-ink' : 'text-[#145c33]')}>
                      {purchase ? '+' : '−'}
                      {cash(e.amount)}
                    </span>
                    <DeleteButton compact label="Borrar movimiento" onConfirm={() => remove.mutate(e.id)} pending={remove.isPending && remove.variables === e.id} />
                  </li>
                );
              })}
            </ul>
          )}
          {s.items.length > 0 && <p className="mt-3 border-t border-black/8 pt-3 text-xs text-slate">{plural(s.items.filter((e) => e.kind === 'PAYMENT').length, 'pago', 'pagos')} y {plural(s.items.filter((e) => e.kind === 'PURCHASE').length, 'compra', 'compras')}. Los pagos aparecen como salidas en la caja.</p>}
        </Card>
      </div>

      <SupplierDrawer open={editing} onClose={() => setEditing(false)} supplier={s} onDeleted={() => router.replace('/admin/proveedores')} />
      <EntryDrawer open={!!entry} onClose={() => setEntry(null)} kind={entry ?? 'PURCHASE'} supplier={s} />
    </>
  );
}
