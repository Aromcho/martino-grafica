'use client';

import Link from 'next/link';
import { ArrowLeft, MessageCircle, Sparkles, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useDrafts } from '@/components/admin/orders/suggestions';
import { Card, Field, Input, LinesInput, LoadingBlock, PageHeader, SaveBar, Switch, control } from '@/components/admin/ui';
import { useAdminMutation, useAdminQuery, useMe } from '@/lib/admin';
import { cn } from '@/lib/cn';
import { formatDateTime, plural } from '@/lib/format';
import type { WhatsappSettings, WhatsappStatus } from '@/lib/types';

/** 5492255123456 → +54 9 2255 12-3456 (para leerlo mejor; se guarda sólo con números) */
function showPhone(n: string) {
  if (!/^549\d{10}$/.test(n)) return n.startsWith('+') ? n : `+${n}`;
  const area = n.slice(3).startsWith('11') ? 2 : 4;
  const rest = n.slice(3 + area);
  return `+54 9 ${n.slice(3, 3 + area)} ${rest.slice(0, -4)}-${rest.slice(-4)}`;
}

function StatusTile({ icon: Icon, tone, title, value, text }: { icon: typeof Wifi; tone: 'ok' | 'wait'; title: string; value: string; text: string }) {
  return (
    <div className="rounded-md bg-white p-4 ring-1 ring-black/8 sm:p-5">
      <p className="flex items-center gap-2 text-sm font-semibold text-slate">
        <Icon className={cn('size-4', tone === 'ok' ? 'text-[#145c33]' : 'text-[#7a5200]')} aria-hidden="true" /> {title}
      </p>
      <p className="mt-1.5 text-[1.15rem] font-extrabold leading-tight text-ink">{value}</p>
      <p className="mt-1 text-sm text-slate">{text}</p>
    </div>
  );
}

export default function WhatsappSettingsPage() {
  const me = useMe();
  const isAdmin = me.data?.role === 'ADMIN';
  const status = useAdminQuery<WhatsappStatus>(['wa-status'], '/admin/whatsapp/status', { refetchInterval: 60_000 });
  const drafts = useDrafts();
  const [s, setS] = useState<WhatsappSettings | null>(null);
  const saved = status.data?.settings;
  useEffect(() => {
    if (saved) setS({ ...saved, excludedNumbers: saved.excludedNumbers.map(showPhone), staffNumbers: saved.staffNumbers.map(showPhone) });
    // sólo cuando cambia lo guardado
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(saved)]);
  const initial = useMemo(() => (saved ? JSON.stringify({ ...saved, excludedNumbers: saved.excludedNumbers.map(showPhone), staffNumbers: saved.staffNumbers.map(showPhone) }) : ''), [saved]);
  const dirty = !!s && JSON.stringify(s) !== initial;
  const save = useAdminMutation<WhatsappSettings>({ method: 'PUT', path: '/admin/whatsapp/settings', invalidate: [['wa-status']], success: 'Ajustes guardados' });

  if (status.isLoading || !status.data || !s) return <LoadingBlock />;
  const st = status.data;
  const set = <K extends keyof WhatsappSettings>(k: K, v: WhatsappSettings[K]) => setS((p) => (p ? { ...p, [k]: v } : p));
  const waiting = drafts.data?.items.length ?? 0;

  return (
    <>
      <PageHeader
        back={
          <Link href="/admin/ajustes" className="mb-3 inline-flex items-center gap-1.5 text-sm font-bold text-slate hover:text-ink">
            <ArrowLeft className="size-4" /> Datos y ajustes
          </Link>
        }
        title="Pedidos por WhatsApp"
        text={isAdmin ? 'Cómo se arman los pedidos a partir de los chats del taller.' : 'Sólo un administrador puede cambiar estos ajustes.'}
      />

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <StatusTile
          icon={st.configured ? Wifi : WifiOff}
          tone={st.configured ? 'ok' : 'wait'}
          title="WhatsApp del taller"
          value={st.configured ? (st.settings.enabled ? 'Conectado y leyendo' : 'Conectado, en pausa') : 'Todavía sin conectar'}
          text={
            st.configured
              ? st.lastMessageAt
                ? `Último mensaje: ${formatDateTime(st.lastMessageAt)} · ${plural(st.messagesLast24h, 'mensaje', 'mensajes')} en 24 h`
                : 'Todavía no entró ningún mensaje.'
              : 'Mientras tanto, los pedidos se arman pegando el mensaje desde Pedidos.'
          }
        />
        <StatusTile
          icon={Sparkles}
          tone={st.ai ? 'ok' : 'wait'}
          title="Lectura con IA"
          value={st.ai ? 'Activa' : 'Falta activarla'}
          text={
            st.ai
              ? st.settings.autoApply
                ? 'Carga los pedidos y los mueve sola. Lo que no tiene claro queda para revisar.'
                : 'Lee el mensaje y arma el pedido. Siempre lo aprueba una persona.'
              : 'Hasta entonces, cada sugerencia se completa a mano con el mensaje a la vista.'
          }
        />
        <StatusTile icon={MessageCircle} tone="ok" title="Sugerencias para revisar" value={waiting ? String(waiting) : 'Ninguna'} text={waiting ? 'Están arriba del tablero de Pedidos.' : 'Cuando haya, aparecen arriba del tablero de Pedidos.'} />
      </div>

      <fieldset disabled={!isAdmin} className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="min-w-0 space-y-5">
          <Card title="Chats que no se leen">
            <Field label="Un número por renglón" hint="Personales, familia y proveedores. Con código de área, por ejemplo 2255 12-3456. De estos chats no se guarda nada. Igual, si la IA ve que un chat es de un proveedor o personal, no toca pedidos.">
              <LinesInput value={s.excludedNumbers} onChange={(v) => set('excludedNumbers', v)} placeholder={'2255 12-3456\n11 1234-5678'} rows={6} />
            </Field>
          </Card>
          <Card title="Equipo del taller">
            <Field label="Celulares de quienes atienden" hint="Un número por renglón. Reciben el resumen de cada mañana y van a poder anotar pedidos mandando un mensaje.">
              <LinesInput value={s.staffNumbers} onChange={(v) => set('staffNumbers', v)} placeholder="2255 12-3456" rows={3} />
            </Field>
          </Card>
        </div>
        <div className="min-w-0 space-y-5">
          <Card title="Lectura de los chats">
            {st.configured ? (
              <div className="space-y-4">
                <Switch checked={s.enabled} onChange={(v) => set('enabled', v)} label="Leer los chats del taller" hint="Apagado no se guarda ningún mensaje." />
                <Switch
                  checked={s.autoApply}
                  onChange={(v) => set('autoApply', v)}
                  label="Actualizar los pedidos solos"
                  hint="Carga los pedidos nuevos y los mueve de estado según el chat (confirmado, en producción, listo, entregado, cancelado). Cada cambio se puede deshacer en Pedidos. Apagado, todo queda como sugerencia para aprobar."
                />
              </div>
            ) : (
              <p className="rounded-lg bg-liner px-3.5 py-3 text-sm text-ink/80">Se va a poder encender cuando el número del taller quede conectado. Lo que cargues en esta pantalla ya queda guardado para ese momento.</p>
            )}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Frase para confirmar" hint="Si el taller la escribe en un chat, el pedido entra directo al tablero.">
                <Input value={s.confirmPhrase} onChange={(e) => set('confirmPhrase', e.target.value)} maxLength={60} />
              </Field>
              <Field label="Resumen de la mañana" hint="A qué hora llega la lista de pendientes.">
                <input type="time" value={s.digestTime} onChange={(e) => set('digestTime', e.target.value || '09:00')} className={cn(control, 'h-11')} />
              </Field>
              <Field label="Guardar los mensajes" hint="Pasados estos días se borran solos. Los pedidos quedan.">
                <span className="flex items-center gap-2">
                  <Input type="number" inputMode="numeric" min={1} max={180} value={s.retentionDays} onChange={(e) => set('retentionDays', Math.min(180, Math.max(1, Math.round(Number(e.target.value)) || 1)))} className="w-24" />
                  <span className="text-sm text-slate">días</span>
                </span>
              </Field>
            </div>
          </Card>
        </div>
      </fieldset>

      <SaveBar dirty={dirty && isAdmin} saving={save.isPending} onSave={() => save.mutate(s)} onReset={() => setS(JSON.parse(initial) as WhatsappSettings)} />
    </>
  );
}
