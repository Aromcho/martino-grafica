'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bot, ChevronDown, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { useAdminQuery } from '@/lib/admin';
import { HttpError, post } from '@/lib/client-api';
import { formatDate, money, timeAgo } from '@/lib/format';
import { ORDER_STATUS_LABEL } from '@/lib/orders';
import type { WaAutoChange, WaAutoChangeList, WorkOrderStatus } from '@/lib/types';
import { DRAFTS_KEY } from './suggestions';

export const AUTO_CHANGES_KEY = ['wa-auto-changes'];
const SHOWN = 4;

const status = (s: string | null) => (s ? (ORDER_STATUS_LABEL[s as WorkOrderStatus] ?? s) : '');

/** Qué hizo WhatsApp, en una línea */
function what(c: WaAutoChange) {
  switch (c.kind) {
    case 'created':
      return `Lo cargó en «${status(c.to)}»`;
    case 'status':
      return `${status(c.from)} → ${status(c.to)}`;
    case 'due_date':
      return `Entrega: ${formatDate(c.to, { weekday: 'short', day: 'numeric', month: 'short' })}`;
    case 'total':
      return `Precio: ${c.from ? `${money(Number(c.from))} → ` : ''}${money(Number(c.to))}`;
    case 'details': {
      try {
        const j = JSON.parse(c.to ?? '{}') as { title?: string; details?: string | null };
        return `Ahora: ${[j.title, j.details].filter(Boolean).join(' · ')}`;
      } catch {
        return 'Cambió lo que pidió';
      }
    }
    default:
      return c.to ?? 'Nota en el pedido';
  }
}

/**
 * Franja "WhatsApp actualizó solo": lo que la lectura automática cargó o cambió en los pedidos en los últimos días,
 * con lo que dijo el chat y un botón para deshacerlo. Si no hay nada, no se muestra.
 */
export function AutoChanges() {
  const qc = useQueryClient();
  const list = useAdminQuery<WaAutoChangeList>(AUTO_CHANGES_KEY, '/admin/whatsapp/changes', { refetchInterval: 60_000 });
  const [all, setAll] = useState(false);
  const undo = useMutation({
    mutationFn: (c: WaAutoChange) => post(`/admin/whatsapp/changes/${c.id}/undo`, {}),
    onSuccess: (_r, c) => {
      toast.success(`${c.order.ref}: se deshizo el cambio`);
      for (const key of [AUTO_CHANGES_KEY, ['orders'], ['stats'], DRAFTS_KEY]) qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => {
      qc.invalidateQueries({ queryKey: AUTO_CHANGES_KEY });
      toast.error(e instanceof HttpError ? e.message : 'No se pudo deshacer');
    },
  });

  const items = list.data?.items ?? [];
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, SHOWN);

  return (
    <section aria-label="Lo que hizo WhatsApp" className="mb-5 rounded-lg bg-white p-3 ring-1 ring-black/10 sm:p-4">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-2 text-[1.02rem] font-extrabold text-ink">
          <Bot className="size-5 text-[#145c33]" aria-hidden="true" />
          WhatsApp actualizó solo
        </h2>
        <p className="min-w-[12rem] flex-1 text-sm text-ink/70">Lo que se leyó en los chats de los últimos días. Si algo está mal, deshacelo.</p>
      </div>
      <ul className="divide-y divide-black/8">
        {shown.map((c) => (
          <li key={c.id} className="flex items-start gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-x-2 text-[0.95rem] leading-snug">
                <Link href={`/admin/pedidos/${c.order.id}`} className="font-bold text-ink underline-offset-2 hover:underline">
                  {c.order.ref} · {c.order.customerName}
                </Link>
                <span className={c.undoneAt ? 'text-slate line-through' : c.kind === 'note' ? 'font-semibold text-ink/70' : 'font-semibold text-[#145c33]'}>{what(c)}</span>
              </p>
              <p className="mt-0.5 truncate text-sm text-ink/70">
                {c.order.title}
                {c.quote ? <span className="text-slate"> · «{c.quote}»</span> : null}
              </p>
              <p className="mt-0.5 text-xs text-slate">
                {timeAgo(c.createdAt)}
                {c.undoneAt ? ' · deshecho' : ''}
              </p>
            </div>
            {c.canUndo && (
              <button
                type="button"
                onClick={() => undo.mutate(c)}
                disabled={undo.isPending}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-bold text-ink ring-1 ring-black/15 hover:ring-black/40 disabled:opacity-50"
              >
                <Undo2 className="size-4" aria-hidden="true" /> Deshacer
              </button>
            )}
          </li>
        ))}
      </ul>
      {items.length > SHOWN && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 inline-flex items-center gap-1 text-sm font-bold text-ink/75 hover:text-ink">
          <ChevronDown className={`size-4 transition-transform ${all ? 'rotate-180' : ''}`} aria-hidden="true" />
          {all ? 'Ver menos' : `Ver todo (${items.length})`}
        </button>
      )}
    </section>
  );
}
