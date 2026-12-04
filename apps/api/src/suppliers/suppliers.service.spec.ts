import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ledger } from './suppliers.service';

const e = (id: string, kind: 'PURCHASE' | 'PAYMENT', day: string, amount: number, createdAt = `${day}T15:00:00.000000Z`) => ({ id, kind, day, amount, createdAt });

test('el saldo sube con cada compra y baja con cada pago', () => {
  const out = ledger([e('a', 'PURCHASE', '2026-12-01', 500_000), e('b', 'PAYMENT', '2026-12-02', 300_000), e('c', 'PURCHASE', '2026-12-03', 191_500)]);
  assert.deepEqual(
    out.map((r) => [r.id, r.balanceAfter]),
    [
      ['c', 391_500],
      ['b', 200_000],
      ['a', 500_000],
    ],
  );
});

test('se ordena por el día real, aunque se haya cargado después', () => {
  // El pago del 1/12 se cargó el 4/12: igual va antes que la compra del 2/12
  const out = ledger([e('compra', 'PURCHASE', '2026-12-02', 100_000), e('pago', 'PAYMENT', '2026-12-01', 40_000, '2026-12-04T13:00:00.000000Z')]);
  assert.deepEqual(
    out.map((r) => [r.id, r.balanceAfter]),
    [
      ['compra', 60_000],
      ['pago', -40_000],
    ],
  );
});

test('dentro del mismo día manda el orden de carga', () => {
  const out = ledger([e('2', 'PAYMENT', '2026-12-03', 50_000, '2026-12-03T18:00:00.000000Z'), e('1', 'PURCHASE', '2026-12-03', 80_000, '2026-12-03T10:00:00.000000Z')]);
  assert.deepEqual(
    out.map((r) => r.id),
    ['2', '1'],
  );
  assert.equal(out[0].balanceAfter, 30_000);
});

test('sin movimientos: lista vacía', () => {
  assert.deepEqual(ledger([]), []);
});
