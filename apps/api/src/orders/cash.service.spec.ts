import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { CashService } from './cash.service';

// resolveRange no toca la base: alcanza con una instancia sin dependencias
const cash = new CashService(null as never, null as never);
const today = '2026-12-02';

test('sin fechas: del 1° del mes hasta hoy', () => {
  assert.deepEqual(cash.resolveRange({}, today), { from: '2026-12-01', to: '2026-12-02' });
});

test('una sola fecha: ese día', () => {
  assert.deepEqual(cash.resolveRange({ from: '2026-11-20' }, today), { from: '2026-11-20', to: '2026-11-20' });
  assert.deepEqual(cash.resolveRange({ to: '2026-11-20' }, today), { from: '2026-11-20', to: '2026-11-20' });
});

test('fechas al revés: se acomodan', () => {
  assert.deepEqual(cash.resolveRange({ from: '2026-12-02', to: '2026-11-29' }, today), { from: '2026-11-29', to: '2026-12-02' });
});

test('fecha inválida o rango de más de un año: error para el usuario', () => {
  assert.throws(() => cash.resolveRange({ from: '2026-02-30' }, today), BadRequestException);
  assert.throws(() => cash.resolveRange({ from: 'ayer' }, today), BadRequestException);
  assert.throws(() => cash.resolveRange({ from: '2025-01-01', to: '2026-12-02' }, today), BadRequestException);
  assert.doesNotThrow(() => cash.resolveRange({ from: '2025-12-02', to: '2026-12-02' }, today)); // 366 días justos
});
