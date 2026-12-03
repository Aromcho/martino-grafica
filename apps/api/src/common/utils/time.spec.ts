import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, daysBetween, dayStart, isYmd, nowInStoreTz } from './time';

test('isYmd acepta sólo días reales con formato AAAA-MM-DD', () => {
  assert.equal(isYmd('2026-12-02'), true);
  assert.equal(isYmd('2028-02-29'), true); // bisiesto
  assert.equal(isYmd('2026-02-30'), false);
  assert.equal(isYmd('2026-13-01'), false);
  assert.equal(isYmd('2/12/2026'), false);
  assert.equal(isYmd(''), false);
  assert.equal(isYmd(undefined), false);
});

test('addDays cruza meses y años', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2026-12-02', 0), '2026-12-02');
});

test('daysBetween cuenta días de calendario', () => {
  assert.equal(daysBetween('2026-12-01', '2026-12-02'), 1);
  assert.equal(daysBetween('2026-12-02', '2026-12-01'), -1);
  assert.equal(daysBetween('2026-01-01', '2026-12-31'), 364);
});

test('dayStart es la medianoche del taller (UTC-3)', () => {
  assert.equal(dayStart('2026-12-02').toISOString(), '2026-12-02T03:00:00.000Z');
});

test('nowInStoreTz: las 23:30 del taller todavía son el mismo día aunque en UTC ya sea el siguiente', () => {
  const t = nowInStoreTz(new Date('2026-12-03T02:30:00Z'));
  assert.equal(t.ymd, '2026-12-02');
  assert.equal(t.weekday, 3); // miércoles
});
