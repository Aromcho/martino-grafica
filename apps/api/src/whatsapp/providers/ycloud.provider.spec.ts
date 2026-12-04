import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { YCloudProvider } from './ycloud.provider';

const SECRET = 'whsec_secreto_de_prueba';
const NOW = 1_796_400_000_000;
const yc = new YCloudProvider(SECRET, 'clave-api', () => NOW);
const sign = (body: string, t = Math.floor(NOW / 1000), secret = SECRET) => `t=${t},s=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

const inbound = (m: Record<string, unknown>) => ({
  id: 'evt_1',
  type: 'whatsapp.inbound_message.received',
  apiVersion: 'v2',
  createTime: '2026-12-04T13:00:00.000Z',
  whatsappInboundMessage: { id: 'msg_1', wamid: 'wamid.IN1', wabaId: '123', from: '+5492255418960', to: '+5491150633206', sendTime: '2026-12-04T13:00:00.000Z', customerProfile: { name: 'Juan Pérez' }, ...m },
});

test('firma válida, vencida, alterada o de otro secreto', () => {
  const body = JSON.stringify(inbound({ type: 'text', text: { body: 'hola' } }));
  const raw = Buffer.from(body);
  assert.equal(yc.verifySignature(raw, { 'ycloud-signature': sign(body) }), true);
  assert.equal(yc.verifySignature(raw, { 'ycloud-signature': sign(body, Math.floor(NOW / 1000) - 3600) }), false, 'vieja');
  assert.equal(yc.verifySignature(Buffer.from(body + ' '), { 'ycloud-signature': sign(body) }), false, 'cuerpo alterado');
  assert.equal(yc.verifySignature(raw, { 'ycloud-signature': sign(body, undefined, 'otro') }), false, 'otro secreto');
  assert.equal(yc.verifySignature(raw, {}), false, 'sin encabezado');
  assert.equal(yc.verifySignature(raw, { 'ycloud-signature': 't=abc,s=zz' }), false, 'mal formado');
  assert.equal(new YCloudProvider(undefined, undefined).verifySignature(raw, { 'ycloud-signature': sign(body) }), false, 'sin secreto cargado');
});

test('texto del cliente', () => {
  const r = yc.parse(inbound({ type: 'text', text: { body: 'Me hacés 2 calcos?' }, context: { from: '+5491150633206', id: 'wamid.PREV' } }));
  assert.deepEqual(r.messages, [
    { type: 'text', text: 'Me hacés 2 calcos?', wamid: 'wamid.IN1', direction: 'IN', fromApp: false, phone: '5492255418960', contactName: 'Juan Pérez', contextWamid: 'wamid.PREV', sentAt: new Date('2026-12-04T13:00:00.000Z') },
  ]);
});

test('audio y foto: el link queda guardado para bajarlo después', () => {
  const a = yc.parse(inbound({ type: 'audio', audio: { id: 'm1', link: 'https://api.ycloud.com/v2/whatsapp/media/download/m1', mime_type: 'audio/ogg; codecs=opus' } })).messages[0];
  assert.equal(a.type, 'audio');
  assert.equal(a.mediaId, 'https://api.ycloud.com/v2/whatsapp/media/download/m1');
  assert.equal(a.text, undefined);
  const i = yc.parse(inbound({ type: 'image', image: { id: 'm2', link: 'https://api.ycloud.com/x', caption: 'El logo', mime_type: 'image/jpeg' } })).messages[0];
  assert.equal(i.text, 'El logo');
  assert.equal(i.mediaMime, 'image/jpeg');
});

test('lo que manda el taller desde el celular entra como respuesta del taller', () => {
  const r = yc.parse({
    id: 'evt_2',
    type: 'whatsapp.smb.message.echoes',
    whatsappMessage: { id: 'x', wamid: 'wamid.OUT1', from: '+5491150633206', to: '+5492255418960', type: 'text', text: { body: 'Pedido confirmado' }, status: 'sent', sendTime: '2026-12-04T13:05:00.000Z' },
  });
  assert.equal(r.messages.length, 1);
  assert.deepEqual([r.messages[0].direction, r.messages[0].fromApp, r.messages[0].phone, r.messages[0].text], ['OUT', true, '5492255418960', 'Pedido confirmado']);
});

test('se descartan grupos, estados, historial, reacciones y eventos raros', () => {
  const ignored = [
    inbound({ type: 'text', text: { body: 'hola grupo' }, groupId: 'g1' }),
    inbound({ type: 'reaction', reaction: { message_id: 'x', emoji: '👍' } }),
    inbound({ type: 'sticker', sticker: { link: 'https://x' } }),
    inbound({ type: 'audio', audio: { id: 'sin-link' } }),
    inbound({ type: 'text', text: { body: 'sin fecha' }, sendTime: 'no', createTime: undefined }),
    { type: 'whatsapp.message.updated', whatsappMessage: { status: 'delivered' } },
    { type: 'whatsapp.smb.history', phase: 0, progress: 50 },
    { type: 'contact.created' },
    null,
    'basura',
  ];
  for (const b of ignored) {
    const r = yc.parse(b);
    assert.equal(r.messages.length, 0, JSON.stringify(b));
    assert.equal(r.ignored, 1);
  }
});

test('sin clave de API no se baja nada', async () => {
  assert.equal(await new YCloudProvider(SECRET, undefined).downloadMedia('https://api.ycloud.com/x'), null);
  assert.equal(await yc.downloadMedia('http://no-https'), null);
});
