'use client';

import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Btn, DeleteButton, EditorDrawer, Field, Input, MoneyInput, SegmentedTabs, Select, Switch, Textarea } from '@/components/admin/ui';
import { useAdminMutation } from '@/lib/admin';
import { cn } from '@/lib/cn';
import { money } from '@/lib/format';
import { PAYMENT_METHODS, todayYmd } from '@/lib/orders';
import type { PaymentMethod, SupplierDetail, SupplierEntryKind, SupplierSummary } from '@/lib/types';

/** Lo que hay que refrescar cuando cambia una cuenta: la lista, la ficha y la caja (sus claves empiezan con "orders", "cash") */
export const SUPPLIER_KEYS = [['suppliers'], ['orders', 'cash']];

/** Lo que más se le compra a un proveedor de gráfica */
const COMMON_PURCHASES = ['Vinilo', 'Vinilo impreso', 'Lona', 'Tinta', 'Laminado', 'Microperforado', 'Remeras', 'Insumos'];

const cash = (n: number) => money(n) || '$0';

/** "Le debemos $X" / "Al día" / "A favor $X" */
export function BalanceBadge({ balance, className }: { balance: number; className?: string }) {
  if (balance > 0) return <Badge tone="red" className={className}>Le debemos {cash(balance)}</Badge>;
  if (balance < 0) return <Badge tone="ok" className={className}>A favor {cash(-balance)}</Badge>;
  return <Badge tone="ok" className={className}>Al día</Badge>;
}

export function balanceLine(balance: number) {
  if (balance > 0) return `Le debemos ${cash(balance)}`;
  if (balance < 0) return `Quedó a favor del taller ${cash(-balance)}`;
  return 'Quedó al día';
}

/** Alta y edición de un proveedor */
export function SupplierDrawer({ open, onClose, supplier, onSaved, onDeleted }: { open: boolean; onClose: () => void; supplier?: SupplierSummary | null; onSaved?: (s: SupplierDetail) => void; onDeleted?: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [archived, setArchived] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(supplier?.name ?? '');
    setPhone(supplier?.phone ?? '');
    setNotes(supplier?.notes ?? '');
    setArchived(supplier?.archived ?? false);
  }, [open, supplier]);

  const save = useAdminMutation<void, SupplierDetail>({
    method: supplier ? 'PATCH' : 'POST',
    path: supplier ? `/admin/suppliers/${supplier.id}` : '/admin/suppliers',
    body: () => ({ name, phone, notes, ...(supplier ? { archived } : {}) }),
    invalidate: SUPPLIER_KEYS,
    success: supplier ? 'Proveedor guardado' : 'Proveedor agregado',
    onSuccess: (s) => {
      onClose();
      onSaved?.(s);
    },
  });
  const remove = useAdminMutation({
    method: 'DELETE',
    path: `/admin/suppliers/${supplier?.id}`,
    invalidate: SUPPLIER_KEYS,
    success: 'Proveedor eliminado',
    onSuccess: () => {
      onClose();
      onDeleted?.();
    },
  });
  const valid = name.trim().length >= 2;

  return (
    <EditorDrawer
      open={open}
      onClose={onClose}
      title={supplier ? 'Editar proveedor' : 'Nuevo proveedor'}
      footer={
        <div className="flex items-center gap-2">
          {supplier && supplier.entries === 0 && <DeleteButton onConfirm={() => remove.mutate(undefined)} pending={remove.isPending} />}
          <Btn type="submit" form="supplier-form" className="flex-1" disabled={!valid || save.isPending}>
            <Check className="size-4" strokeWidth={3} /> {supplier ? 'Guardar' : 'Agregar proveedor'}
          </Btn>
        </div>
      }
    >
      <form
        id="supplier-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) save.mutate();
        }}
      >
        <Field label="Nombre">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej: Distribuidora de vinilos" autoFocus={!supplier} maxLength={80} />
        </Field>
        <Field label="Teléfono" optional>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="+54 9 11 …" maxLength={24} />
        </Field>
        <Field label="Qué se le compra" optional hint="Vinilos, lonas, tintas… o cualquier dato útil (alias, días de entrega).">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={500} />
        </Field>
        {supplier && (
          <div className="border-t border-black/8 pt-3">
            <Switch checked={archived} onChange={setArchived} label="Archivado" hint="Ya no se le compra. Su cuenta se guarda y queda al final de la lista." />
            {supplier.entries > 0 && <p className="mt-2 text-xs text-slate">Tiene compras o pagos anotados, por eso no se puede borrar: archivalo.</p>}
          </div>
        )}
      </form>
    </EditorDrawer>
  );
}

/**
 * Anotar una compra (lo que se le debe) o un pago (lo que se le saldó).
 * Sin proveedor fijo, deja elegirlo de la lista.
 */
export function EntryDrawer({
  open,
  onClose,
  kind: initialKind,
  supplier,
  suppliers,
}: {
  open: boolean;
  onClose: () => void;
  kind: SupplierEntryKind;
  supplier?: Pick<SupplierSummary, 'id' | 'name' | 'balance'> | null;
  suppliers?: SupplierSummary[];
}) {
  const [kind, setKind] = useState<SupplierEntryKind>(initialKind);
  const [supplierId, setSupplierId] = useState('');
  const [day, setDay] = useState(todayYmd());
  const [amount, setAmount] = useState<number | null>(null);
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('EFECTIVO');

  useEffect(() => {
    if (!open) return;
    setKind(initialKind);
    setSupplierId(supplier?.id ?? '');
    setDay(todayYmd());
    setAmount(null);
    setDescription('');
    setMethod('EFECTIVO');
  }, [open, initialKind, supplier]);

  const current = supplier ?? suppliers?.find((s) => s.id === supplierId) ?? null;
  const purchase = kind === 'PURCHASE';
  const add = useAdminMutation<void, SupplierDetail>({
    method: 'POST',
    path: () => `/admin/suppliers/${current?.id}/entries`,
    body: () => ({ kind, day, amount, description, ...(purchase ? {} : { method }) }),
    invalidate: [...SUPPLIER_KEYS, ['supplier', current?.id ?? '']],
    success: (r) => `${purchase ? 'Compra anotada' : 'Pago anotado'}. ${balanceLine(r.balance)}`,
    onSuccess: onClose,
  });
  const valid = !!current && !!amount && amount > 0 && !!day && day <= todayYmd() && (!purchase || description.trim().length > 0);
  const options = (suppliers ?? []).filter((s) => !s.archived);

  return (
    <EditorDrawer
      open={open}
      onClose={onClose}
      title={purchase ? 'Anotar compra' : 'Anotar pago'}
      footer={
        <Btn type="submit" form="entry-form" variant={purchase ? 'ink' : 'lime'} className="w-full" disabled={!valid || add.isPending}>
          <Check className="size-4" strokeWidth={3} /> {purchase ? 'Anotar compra' : 'Anotar pago'}
          {amount ? ` de ${cash(amount)}` : ''}
        </Btn>
      }
    >
      <form
        id="entry-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) add.mutate();
        }}
      >
        <SegmentedTabs
          value={kind}
          onChange={setKind}
          options={[
            { value: 'PURCHASE', label: 'Compra' },
            { value: 'PAYMENT', label: 'Pago' },
          ]}
        />
        <p className="-mt-1 text-sm text-slate">{purchase ? 'Lo que se le compró: suma a lo que se le debe.' : 'Lo que se le pagó: baja lo que se le debe y sale de la caja ese día.'}</p>

        {supplier ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-liner px-3.5 py-2.5">
            <span className="font-bold">{supplier.name}</span>
            <BalanceBadge balance={supplier.balance} />
          </div>
        ) : (
          <Field label="Proveedor">
            <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Elegí el proveedor</option>
              {options.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.balance > 0 ? ` · se le debe ${cash(s.balance)}` : ''}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Importe">
            <MoneyInput value={amount} onChange={setAmount} placeholder="0" />
          </Field>
          <Field label="Fecha">
            <Input type="date" value={day} max={todayYmd()} onChange={(e) => setDay(e.target.value)} className="h-11" />
          </Field>
        </div>
        {!purchase && current && current.balance > 0 && (
          <button type="button" onClick={() => setAmount(current.balance)} className="-mt-2 text-sm font-bold text-ink underline underline-offset-4">
            Pagar todo lo que se le debe ({cash(current.balance)})
          </button>
        )}

        {purchase ? (
          <Field label="Qué se compró">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ej: 2 rollos de vinilo blanco" maxLength={300} />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {COMMON_PURCHASES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDescription((d) => (d.trim() ? `${d.trim()}, ${c.toLowerCase()}` : c))}
                  className="rounded-full bg-liner px-3 py-1 text-sm font-semibold text-ink ring-1 ring-black/8 hover:ring-black/30"
                >
                  {c}
                </button>
              ))}
            </div>
          </Field>
        ) : (
          <>
            <Field label="Cómo se pagó">
              <div className="flex flex-wrap gap-1.5">
                {PAYMENT_METHODS.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    aria-pressed={method === m.value}
                    onClick={() => setMethod(m.value)}
                    className={cn('h-10 rounded-lg px-3.5 text-sm font-bold ring-1 transition-colors', method === m.value ? 'bg-ink text-white ring-ink' : 'bg-white text-ink ring-black/15 hover:ring-black/40')}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Nota" optional>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ej: a cuenta de la última compra" maxLength={300} />
            </Field>
          </>
        )}
      </form>
    </EditorDrawer>
  );
}
