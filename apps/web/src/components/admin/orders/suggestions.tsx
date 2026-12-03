'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardPaste, MessageCircle, Mic, PencilLine, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Btn, EditorDrawer, Textarea } from '@/components/admin/ui';
import { useAdminMutation, useAdminQuery } from '@/lib/admin';
import { HttpError, post } from '@/lib/client-api';
import { formatDate, money, timeAgo } from '@/lib/format';
import type { OrderDraft, OrderDraftList, WorkOrderDetail } from '@/lib/types';

export const DRAFTS_KEY = ['wa-drafts'];

/** Sugerencias que esperan revisión. La misma consulta alimenta la franja de Pedidos y el contador del menú. */
export function useDrafts(enabled = true) {
  return useAdminQuery<OrderDraftList>(DRAFTS_KEY, '/admin/whatsapp/drafts', { enabled, refetchInterval: 60_000 });
}

function DraftCard({ d, onReview, onApprove, onDiscard, busy }: { d: OrderDraft; onReview: () => void; onApprove: () => void; onDiscard: () => void; busy: boolean }) {
  const due = d.dueDate ? formatDate(d.dueDate, { weekday: 'short', day: 'numeric', month: 'short' }) : d.dueNote;
  return (
    <li className="flex w-[19.5rem] max-w-[86vw] shrink-0 flex-col rounded-md bg-white p-3.5 text-ink ring-1 ring-black/10">
      <div className="flex items-center gap-1.5">
        {d.confirmed ? <Badge tone="ok">El cliente confirmó</Badge> : d.ai ? <Badge tone="warn">Sin confirmar</Badge> : <Badge tone="neutral">Para completar</Badge>}
        {d.origin === 'audio' && (
          <Badge tone="neutral" className="px-1.5">
            <Mic className="size-3.5" aria-hidden="true" /> Audio
          </Badge>
        )}
        <span className="ml-auto truncate text-xs text-slate">{timeAgo(d.createdAt)}</span>
        <button type="button" onClick={onDiscard} disabled={busy} className="-mr-1.5 grid size-8 shrink-0 place-items-center rounded-md text-slate hover:bg-black/5 hover:text-ink disabled:opacity-50" aria-label="Descartar la sugerencia" title="Descartar">
          <X className="size-4" />
        </button>
      </div>
      <p className="mt-1.5 truncate font-bold leading-snug">{d.customerName || <span className="font-semibold text-slate">Falta el nombre del cliente</span>}</p>
      {d.title ? (
        <p className="mt-0.5 line-clamp-2 text-sm leading-snug text-ink/75">
          <span className="font-semibold text-ink">{d.title}</span>
          {d.details ? ` · ${d.details}` : ''}
        </p>
      ) : (
        <p className="mt-0.5 text-sm text-slate">Falta anotar qué pidió</p>
      )}
      {(due || d.total != null || d.deposit != null) && (
        <p className="tabular mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs font-semibold text-ink/80">
          {due && <span>Para: {due}</span>}
          {d.total != null && <span>Total {money(d.total)}</span>}
          {d.deposit != null && <span>Seña {money(d.deposit)}</span>}
        </p>
      )}
      {d.excerpt && (
        <div className="mt-2.5 rounded bg-liner px-2.5 py-2">
          <p className="line-clamp-3 whitespace-pre-line text-[0.8rem] leading-snug text-ink/70">{d.excerpt}</p>
        </div>
      )}
      <div className="mt-auto flex gap-2 pt-3">
        {d.complete ? (
          <>
            <Btn variant="lime" size="sm" className="flex-1" onClick={onApprove} disabled={busy}>
              <Check className="size-4" strokeWidth={3} /> Aprobar
            </Btn>
            <Btn variant="outline" size="sm" onClick={onReview} disabled={busy}>
              <PencilLine className="size-4" /> Revisar
            </Btn>
          </>
        ) : (
          <Btn variant="ink" size="sm" className="flex-1" onClick={onReview} disabled={busy}>
            <PencilLine className="size-4" /> Completar y aprobar
          </Btn>
        )}
      </div>
    </li>
  );
}

/**
 * Franja "Sugerencias de WhatsApp": pedidos armados a partir de un chat. Nada entra al tablero
 * hasta que alguien lo aprueba (de un toque, o revisándolo en el formulario de siempre).
 */
export function Suggestions({ onReview, onPaste }: { onReview: (d: OrderDraft) => void; onPaste: () => void }) {
  const qc = useQueryClient();
  const drafts = useDrafts();
  const refresh = () => qc.invalidateQueries({ queryKey: DRAFTS_KEY });

  const approve = useAdminMutation<OrderDraft, WorkOrderDetail>({
    method: 'POST',
    path: (d) => `/admin/whatsapp/drafts/${d.id}/approve`,
    body: () => ({}),
    invalidate: [DRAFTS_KEY, ['orders'], ['stats']],
    success: (o) => `${o.ref} · ${o.customerName}: anotado en «Por hacer»`,
  });
  const discard = useMutation({
    mutationFn: (d: OrderDraft) => post(`/admin/whatsapp/drafts/${d.id}/discard`, {}),
    onSuccess: (_res, d) => {
      refresh();
      toast('Sugerencia descartada', {
        duration: 7000,
        action: {
          label: 'Deshacer',
          onClick: () =>
            post(`/admin/whatsapp/drafts/${d.id}/restore`)
              .then(refresh)
              .catch(() => toast.error('No se pudo recuperar la sugerencia')),
        },
      });
    },
    onError: (e) => {
      refresh();
      toast.error(e instanceof HttpError ? e.message : 'No se pudo descartar');
    },
  });

  const items = drafts.data?.items ?? [];
  const busyId = approve.isPending ? approve.variables?.id : discard.isPending ? discard.variables?.id : null;
  const pasteButton = (
    <button type="button" onClick={onPaste} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-white px-3.5 text-sm font-bold text-ink ring-1 ring-black/15 transition-shadow hover:ring-black/40">
      <ClipboardPaste className="size-4" /> Pegar mensaje
    </button>
  );

  // Sin sugerencias: una línea, para que se sepa que se puede armar un pedido con un mensaje
  if (!items.length)
    return (
      <section aria-label="Pedidos por WhatsApp" className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-[#e9f9ef] px-3.5 py-2.5 ring-1 ring-[#145c33]/15">
        <MessageCircle className="size-5 shrink-0 text-[#145c33]" aria-hidden="true" />
        <p className="min-w-[12rem] flex-1 text-sm text-ink/80">
          <b className="text-ink">¿Te pidieron algo por WhatsApp?</b> {drafts.data?.ai ? 'Pegá el mensaje y se arma el pedido.' : 'Pegá el mensaje y anotá el pedido con el texto a la vista.'}
        </p>
        {pasteButton}
      </section>
    );

  return (
    <section aria-label="Sugerencias de WhatsApp" className="mb-5 rounded-lg bg-[#e9f9ef] p-3 ring-1 ring-[#145c33]/15 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="flex items-center gap-2 text-[1.02rem] font-extrabold text-ink">
          <MessageCircle className="size-5 text-[#145c33]" aria-hidden="true" />
          Sugerencias de WhatsApp
          <span className="tabular rounded bg-ink px-1.5 py-0.5 text-xs font-bold text-lime">{items.length}</span>
        </h2>
        <p className="min-w-[12rem] flex-1 text-sm text-ink/70">Pedidos que salieron de un chat. Aprobalos para que entren al tablero.</p>
        {pasteButton}
      </div>
      <ul className="scroll-x -mx-3 gap-3 px-3 pb-1 sm:-mx-4 sm:px-4">
        {items.map((d) => (
          <DraftCard key={d.id} d={d} busy={busyId === d.id} onReview={() => onReview(d)} onApprove={() => approve.mutate(d)} onDiscard={() => discard.mutate(d)} />
        ))}
      </ul>
    </section>
  );
}

/** Pegar el mensaje del cliente para que se arme el pedido (mientras no esté la lectura automática, y para casos sueltos después) */
export function PasteDrawer({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (d: OrderDraft) => void }) {
  const drafts = useDrafts(open);
  const ai = drafts.data?.ai ?? false;
  const [text, setText] = useState('');
  useEffect(() => {
    if (open) setText('');
  }, [open]);

  const create = useAdminMutation<void, { draft: OrderDraft; ai: boolean; isOrder: boolean }>({
    method: 'POST',
    path: '/admin/whatsapp/drafts',
    body: () => ({ text }),
    invalidate: [DRAFTS_KEY],
    success: false,
    onSuccess: (res) => {
      if (res.ai && !res.isOrder) toast.warning('En ese mensaje no encontré un pedido. Revisá los datos antes de guardarlo.');
      onCreated(res.draft);
    },
  });
  const pasteClipboard = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t.trim()) setText((p) => (p.trim() ? `${p.trim()}\n${t.trim()}` : t.trim()));
      else toast('No hay texto copiado');
    } catch {
      toast('Mantené apretado el cuadro de texto y elegí «Pegar»');
    }
  };
  const ready = text.trim().length >= 5 && !create.isPending;

  return (
    <EditorDrawer
      open={open}
      onClose={onClose}
      title="Pegar un mensaje de WhatsApp"
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-sm text-slate">{create.isPending ? (ai ? 'Leyendo el mensaje…' : 'Guardando…') : ''}</p>
          <Btn variant="lime" disabled={!ready} onClick={() => create.mutate()}>
            {ai ? <Sparkles className="size-4" /> : <Check className="size-4" strokeWidth={3} />} {ai ? 'Armar el pedido' : 'Seguir'}
          </Btn>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-[0.95rem] text-ink/80">
          Copiá en WhatsApp el mensaje del cliente (o varios de la charla) y pegalo acá. {ai ? 'El pedido se arma solo y lo revisás antes de guardarlo.' : 'Después completás los datos con el mensaje a la vista.'}
        </p>
        <Textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Hola! Necesito 2 carteles de lona de 2 x 1 m para el viernes.\nDale, te paso la seña por transferencia.'} maxLength={6000} autoFocus />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Btn variant="outline" size="sm" onClick={pasteClipboard}>
            <ClipboardPaste className="size-4" /> Pegar lo copiado
          </Btn>
          <p className="text-xs text-slate">En WhatsApp: mantené apretado el mensaje y tocá «Copiar».</p>
        </div>
      </div>
    </EditorDrawer>
  );
}
