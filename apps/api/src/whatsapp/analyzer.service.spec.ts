import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { ConfigService } from '@nestjs/config';
import { AnalyzerService, normalizeFields } from './analyzer.service';

const config = (env: Record<string, string>) => ({ get: (k: string) => env[k] }) as unknown as ConfigService;
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('normalizeFields', () => {
  it('pasa un pedido completo al formato del panel', () => {
    const f = normalizeFields({ es_pedido: true, confirmado: true, cliente: '  Panadería  El Sol ', telefono: '+54 9 2255 12-3456', trabajo: '2 carteles', detalle: 'De 2 x 1 m\nen lona', entrega: 'colocacion', fecha_entrega: '2026-12-04', nota_entrega: 'urgente', total: 480000, sena: 100000 });
    assert.deepEqual(f, { customerName: 'Panadería El Sol', phone: '+54 9 2255 12-3456', title: '2 carteles', details: 'De 2 x 1 m\nen lona', delivery: 'INSTALL', dueDate: '2026-12-04', dueNote: null, total: 480000, deposit: 100000, confirmed: true });
  });

  it('descarta lo que no sirve en vez de inventar', () => {
    const f = normalizeFields({ confirmado: 'sí', cliente: 7, telefono: 'el de siempre', trabajo: 'Calcos', entrega: 'moto', fecha_entrega: '04/12', nota_entrega: 'antes del finde', total: -5, sena: 20000 });
    assert.equal(f.confirmed, false);
    assert.equal(f.customerName, '');
    assert.equal(f.phone, null);
    assert.equal(f.delivery, 'PICKUP');
    assert.equal(f.dueDate, null);
    assert.equal(f.dueNote, 'antes del finde');
    assert.equal(f.total, null);
    assert.equal(f.deposit, 20000);
  });

  it('no acepta una seña mayor que el total ni una fecha que no existe', () => {
    const f = normalizeFields({ trabajo: 'Lona', total: 45000, sena: 90000, fecha_entrega: '2026-02-31' });
    assert.equal(f.deposit, null);
    assert.equal(f.dueDate, null);
  });

  it('aguanta una respuesta vacía', () => {
    assert.equal(normalizeFields(null).title, '');
    assert.equal(normalizeFields('hola').customerName, '');
  });
});

describe('AnalyzerService', () => {
  it('sin clave no llama a nadie', async () => {
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return new Response('{}');
    }) as typeof fetch;
    const a = new AnalyzerService(config({}));
    assert.equal(a.configured, false);
    assert.equal(await a.analyze('Hola, quiero 100 calcos', '2026-12-03'), null);
    assert.equal(called, false);
  });

  it('manda el chat con la fecha de hoy y lee el pedido que devuelve la herramienta', async () => {
    let sent: { url: string; headers: Record<string, string>; body: { model: string; system: string; tools: { name: string }[]; messages: { content: string }[] } } | undefined;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      sent = { url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) };
      return new Response(JSON.stringify({ content: [{ type: 'text', text: 'Listo' }, { type: 'tool_use', name: 'anotar_pedido', input: { es_pedido: true, confirmado: false, cliente: 'Pit', trabajo: 'Calcos', total: 30000 } }] }), { status: 200 });
    }) as typeof fetch;
    const a = new AnalyzerService(config({ ANTHROPIC_API_KEY: 'clave-de-prueba' }));
    const res = await a.analyze('Pit: hola, cuánto 100 calcos?\nTaller: 30 mil', '2026-12-03');
    assert.equal(sent?.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(sent?.headers['x-api-key'], 'clave-de-prueba');
    assert.equal(sent?.headers['anthropic-version'], '2023-06-01');
    assert.equal(sent?.body.model, 'claude-haiku-5-5');
    assert.match(sent!.body.system, /Hoy es jueves 2026-12-03/);
    assert.equal(sent?.body.tools[0].name, 'anotar_pedido');
    assert.match(sent!.body.messages[0].content, /<chat>\nPit: hola/);
    assert.equal(res?.isOrder, true);
    assert.equal(res?.fields.customerName, 'Pit');
    assert.equal(res?.fields.total, 30000);
    assert.equal(res?.fields.confirmed, false);
  });

  it('usa el modelo del .env si se cargó otro', async () => {
    let model = '';
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      model = JSON.parse(init.body as string).model;
      return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'anotar_pedido', input: { es_pedido: false, confirmado: false, trabajo: '' } }] }));
    }) as typeof fetch;
    const res = await new AnalyzerService(config({ ANTHROPIC_API_KEY: 'k', WA_AI_MODEL: 'otro-modelo' })).analyze('Buen día!', '2026-12-03');
    assert.equal(model, 'otro-modelo');
    assert.equal(res?.isOrder, false);
  });

  it('si la IA falla o contesta sin la herramienta, devuelve null y no rompe', async () => {
    const a = new AnalyzerService(config({ ANTHROPIC_API_KEY: 'k' }));
    globalThis.fetch = (async () => new Response('{"error":"overloaded"}', { status: 529 })) as typeof fetch;
    assert.equal(await a.analyze('Quiero un cartel', '2026-12-03'), null);
    globalThis.fetch = (async () => new Response(JSON.stringify({ content: [{ type: 'text', text: 'No sé' }] }))) as typeof fetch;
    assert.equal(await a.analyze('Quiero un cartel', '2026-12-03'), null);
    globalThis.fetch = (async () => {
      throw new Error('sin red');
    }) as typeof fetch;
    assert.equal(await a.analyze('Quiero un cartel', '2026-12-03'), null);
  });
});
