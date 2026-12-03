import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waPhone } from './whatsapp.types';

test('waPhone lleva los teléfonos argentinos al formato de WhatsApp', () => {
  assert.equal(waPhone('2255 12-3456'), '5492255123456');
  assert.equal(waPhone('02255 123456'), '5492255123456');
  assert.equal(waPhone('+54 9 2255 12-3456'), '5492255123456');
  assert.equal(waPhone('+54 2255 123456'), '5492255123456');
  assert.equal(waPhone('11 1234-5678'), '5491112345678');
  assert.equal(waPhone('0054 9 11 1234 5678'), '5491112345678');
});

test('waPhone deja como están los de otro país y lo que no es un teléfono', () => {
  assert.equal(waPhone('+34 612 345 678'), '34612345678');
  assert.equal(waPhone('hola'), '');
  assert.equal(waPhone(null), '');
});
