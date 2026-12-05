import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { ConfigService } from '@nestjs/config';
import { AnalyzerService, normalizeChanges, normalizeFields } from './analyzer.service';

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

describe('normalizeChanges', () => {
  const known = new Set([42, 7]);

  it('sólo acepta pedidos que se le pasaron y pasa cada estado al del tablero', () => {
    const ch = normalizeChanges(
      [
        { pedido: '#0042', estado: 'listo', cita: 'ya está listo' },
        { pedido: '#0099', estado: 'entregado', cita: 'otro pedido' },
        { pedido: '7', estado: 'cancelado', fecha_entrega: '2026-12-10', total: 50000, pago: 20000, nota: 'cambia el color', cita: 'mejor no' },
      ],
      known,
    );
    assert.deepEqual(ch, [
      { number: 42, status: 'READY', dueDate: null, total: null, paid: null, title: null, details: null, note: null, quote: 'ya está listo' },
      { number: 7, status: 'CANCELLED', dueDate: '2026-12-10', total: 50000, paid: 20000, title: null, details: null, note: 'cambia el color', quote: 'mejor no' },
    ]);
  });

  it('toma el trabajo y el detalle nuevos cuando el cliente cambia lo que pidió', () => {
    const [ch] = normalizeChanges([{ pedido: '#0042', estado: '', trabajo: ' Calcos  de la Fórmula 2 ', detalle: '15 x 15 cm', cita: 'que sean de 15 por 15' }], known);
    assert.deepEqual([ch.title, ch.details, ch.status], ['Calcos de la Fórmula 2', '15 x 15 cm', null]);
  });

  it('descarta lo que no cambia nada o viene mal escrito', () => {
    assert.deepEqual(normalizeChanges([{ pedido: '#0042', estado: '', cita: 'hola' }, { pedido: '#0042', estado: 'volando', fecha_entrega: 'mañana', total: -3 }], known), []);
    assert.deepEqual(normalizeChanges('nada', known), []);
    assert.deepEqual(normalizeChanges(null, known), []);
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

  const reply = (input: unknown) => (async () => new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'anotar_pedido', input }] }))) as unknown as typeof fetch;

  it('con un proveedor o un chat personal no hay pedido ni cambios', async () => {
    const a = new AnalyzerService(config({ ANTHROPIC_API_KEY: 'k' }));
    const known = { text: '#0042 · Lona (Listo)', numbers: new Set([42]) };
    globalThis.fetch = reply({ tipo_chat: 'proveedor', es_pedido: true, seguro: true, trabajo: 'Vinilo', cambios: [{ pedido: '#0042', estado: 'entregado', cita: 'ya te lo mandé' }] });
    const res = await a.analyze('te paso la lista de precios del vinilo', '2026-12-04', known);
    assert.deepEqual([res?.kind, res?.isOrder, res?.changes], ['proveedor', false, []]);
    globalThis.fetch = reply({ tipo_chat: 'cualquiera', es_pedido: true, trabajo: 'Lona' });
    assert.equal((await a.analyze('quiero una lona', '2026-12-04'))?.kind, 'cliente');
  });

  it('lee los cambios de los pedidos cargados y si está segura', async () => {
    const a = new AnalyzerService(config({ ANTHROPIC_API_KEY: 'k' }));
    globalThis.fetch = reply({ tipo_chat: 'cliente', es_pedido: false, seguro: true, cambios: [{ pedido: '#0042', estado: 'entregado', cita: 'ya lo retiré' }] });
    const res = await a.analyze('ya lo retiré, gracias', '2026-12-04', { text: '#0042 · Lona (Listo)', numbers: new Set([42]) });
    assert.equal(res?.sure, true);
    assert.equal(res?.isOrder, false);
    assert.deepEqual(res?.changes.map((c) => [c.number, c.status]), [[42, 'DELIVERED']]);
    globalThis.fetch = reply({ es_pedido: true, trabajo: 'Lona', cambios: [{ pedido: '#0042', estado: 'listo' }] });
    const sinDatos = await a.analyze('ya lo retiré', '2026-12-04');
    assert.equal(sinDatos?.sure, false, 'si no dice que está segura, no lo está');
    assert.deepEqual(sinDatos?.changes, [], 'sin pedidos cargados no hay cambios');
  });

  it('manda las fotos antes del texto, numeradas como en la charla', async () => {
    let content: { type: string; text?: string; source?: { media_type: string; data: string } }[] = [];
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      content = JSON.parse(init.body as string).messages[0].content;
      return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'anotar_pedido', input: { es_pedido: false } }] }));
    }) as typeof fetch;
    await new AnalyzerService(config({ ANTHROPIC_API_KEY: 'k' })).analyze('[04/12 10:00] Cliente: (foto 1) te pagué', '2026-12-04', undefined, [{ n: 1, mime: 'image/jpeg', data: Buffer.from('jpg') }]);
    assert.deepEqual(
      content.map((b) => b.type),
      ['text', 'image', 'text'],
    );
    assert.equal(content[0].text, 'Foto 1:');
    assert.deepEqual(content[1].source, { type: 'base64', media_type: 'image/jpeg', data: Buffer.from('jpg').toString('base64') });
    assert.match(content[2].text!, /<chat>\n\[04\/12 10:00\] Cliente: \(foto 1\) te pagué/);
  });
});
