import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { MetaCloudProvider } from './meta-cloud.provider';

const SECRET = 'secreto-de-prueba';
const meta = new MetaCloudProvider(SECRET, 'token-de-alta');
const wrap = (field: string, value: Record<string, unknown>) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: '102290129340398', changes: [{ field, value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '5491150633206', phone_number_id: '106540352242922' }, ...value } }] }],
});
const inbound = (messages: unknown[], extra: Record<string, unknown> = {}) => wrap('messages', { contacts: [{ profile: { name: 'Juan Pérez' }, wa_id: '5492255418960' }], messages, ...extra });
const echoes = (message_echoes: unknown[]) => wrap('smb_message_echoes', { message_echoes });

test('mensaje de texto del cliente', () => {
  const r = meta.parse(inbound([{ from: '5492255418960', id: 'wamid.A1', timestamp: '1796180400', type: 'text', text: { body: 'Hola, me hacés 2 calcos para el viernes?' } }]));
  assert.equal(r.messages.length, 1);
  assert.deepEqual(r.messages[0], {
    type: 'text',
    text: 'Hola, me hacés 2 calcos para el viernes?',
    wamid: 'wamid.A1',
    direction: 'IN',
    fromApp: false,
    phone: '5492255418960',
    contextWamid: undefined,
    sentAt: new Date(1796180400 * 1000),
    contactName: 'Juan Pérez',
  });
});

test('audio y foto con epígrafe: se guarda el adjunto y el texto', () => {
  const r = meta.parse(
    inbound([
      { from: '5492255418960', id: 'wamid.A2', timestamp: '1796180460', type: 'audio', audio: { id: 'MEDIA1', mime_type: 'audio/ogg; codecs=opus', voice: true } },
      { from: '5492255418960', id: 'wamid.A3', timestamp: '1796180520', type: 'image', image: { id: 'MEDIA2', mime_type: 'image/jpeg', caption: 'Este es el logo' }, context: { id: 'wamid.A1' } },
    ]),
  );
  assert.equal(r.messages.length, 2);
  assert.equal(r.messages[0].type, 'audio');
  assert.equal(r.messages[0].mediaId, 'MEDIA1');
  assert.equal(r.messages[0].text, undefined);
  assert.equal(r.messages[1].text, 'Este es el logo');
  assert.equal(r.messages[1].mediaMime, 'image/jpeg');
  assert.equal(r.messages[1].contextWamid, 'wamid.A1');
});

test('respuestas a botones cuentan como texto', () => {
  const r = meta.parse(
    inbound([
      { from: '5492255418960', id: 'wamid.B1', timestamp: '1796180400', type: 'button', button: { text: 'Sí, confirmo', payload: 'x' } },
      { from: '5492255418960', id: 'wamid.B2', timestamp: '1796180400', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: '1', title: 'Retiro en el taller' } } },
    ]),
  );
  assert.deepEqual(
    r.messages.map((m) => [m.type, m.text]),
    [
      ['text', 'Sí, confirmo'],
      ['text', 'Retiro en el taller'],
    ],
  );
});

test('lo que no sirve para armar pedidos se descarta', () => {
  const r = meta.parse(
    inbound(
      [
        { from: '5492255418960', id: 'wamid.C1', timestamp: '1796180400', type: 'reaction', reaction: { message_id: 'wamid.A1', emoji: '👍' } },
        { from: '5492255418960', id: 'wamid.C2', timestamp: '1796180400', type: 'sticker', sticker: { id: 'S1', mime_type: 'image/webp' } },
        { from: '5492255418960', id: 'wamid.C3', timestamp: '1796180400', type: 'location', location: { latitude: -37.26, longitude: -56.97 } },
        { from: '5492255418960', id: 'wamid.C4', timestamp: '1796180400', type: 'text', text: { body: '   ' } },
        { from: '5492255418960', timestamp: '1796180400', type: 'text', text: { body: 'sin id' } },
      ],
      { statuses: [{ id: 'wamid.X', status: 'delivered' }] },
    ),
  );
  assert.equal(r.messages.length, 0);
  assert.equal(r.ignored, 6);
});

test('eco: lo que el taller responde desde el celular queda a nombre del cliente', () => {
  const r = meta.parse(echoes([{ from: '5491150633206', to: '5492255418960', id: 'wamid.E1', timestamp: '1796180700', type: 'text', text: { body: 'Pedido confirmado, lo tenés el viernes' } }]));
  assert.equal(r.messages.length, 1);
  assert.equal(r.messages[0].direction, 'OUT');
  assert.equal(r.messages[0].fromApp, true);
  assert.equal(r.messages[0].phone, '5492255418960');
  assert.equal(r.messages[0].contactName, undefined);
});

test('eco de borrado y de edición', () => {
  const r = meta.parse(
    echoes([
      { from: '5491150633206', to: '5492255418960', id: 'wamid.E2', timestamp: '1796180800', type: 'revoke', revoke: { original_message_id: 'wamid.E1' } },
      { from: '5491150633206', to: '5492255418960', id: 'wamid.E3', timestamp: '1796180900', type: 'edit', edit: { original_message_id: 'wamid.E0', message: { type: 'text', text: { body: 'Lo tenés el sábado' } } } },
      { from: '5491150633206', to: '5492255418960', id: 'wamid.E4', timestamp: '1796180900', type: 'edit', edit: { original_message_id: 'wamid.E9', message: { type: 'image', image: { id: 'M9', mime_type: 'image/jpeg', caption: 'Foto del cartel terminado' } } } },
    ]),
  );
  assert.deepEqual(r.revoked, ['wamid.E1']);
  assert.deepEqual(r.edits, [
    { wamid: 'wamid.E0', text: 'Lo tenés el sábado' },
    { wamid: 'wamid.E9', text: 'Foto del cartel terminado' },
  ]);
  assert.equal(r.messages.length, 0);
});

test('avisos de otro tipo o mal formados no rompen', () => {
  assert.deepEqual(meta.parse(wrap('history', { history: [] })), { messages: [], edits: [], revoked: [], ignored: 1 });
  for (const junk of [null, undefined, 'hola', 42, [], {}, { entry: 'x' }, { entry: [{ changes: [{ field: 'messages' }] }] }]) {
    assert.deepEqual(meta.parse(junk), { messages: [], edits: [], revoked: [], ignored: 0 });
  }
});

test('firma: sólo pasa el cuerpo firmado con el secreto', () => {
  const body = Buffer.from(JSON.stringify(inbound([])));
  const sign = (secret: string, data: Buffer) => 'sha256=' + createHmac('sha256', secret).update(data).digest('hex');
  assert.equal(meta.verifySignature(body, { 'x-hub-signature-256': sign(SECRET, body) }), true);
  assert.equal(meta.verifySignature(body, { 'x-hub-signature-256': sign('otro-secreto', body) }), false);
  assert.equal(meta.verifySignature(Buffer.concat([body, Buffer.from(' ')]), { 'x-hub-signature-256': sign(SECRET, body) }), false);
  assert.equal(meta.verifySignature(body, { 'x-hub-signature-256': 'sha256=abc' }), false);
  assert.equal(meta.verifySignature(body, {}), false);
  // Sin secreto cargado no pasa nada, ni siquiera lo firmado con cadena vacía
  assert.equal(new MetaCloudProvider(undefined, undefined).verifySignature(body, { 'x-hub-signature-256': sign('', body) }), false);
});

test('alta del webhook: devuelve el desafío sólo con el token correcto', () => {
  assert.equal(meta.verifyChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': 'token-de-alta', 'hub.challenge': '1158201444' }), '1158201444');
  assert.equal(meta.verifyChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': 'otro', 'hub.challenge': '1158201444' }), null);
  assert.equal(meta.verifyChallenge({ 'hub.mode': 'unsubscribe', 'hub.verify_token': 'token-de-alta', 'hub.challenge': '1' }), null);
  assert.equal(new MetaCloudProvider('s', undefined).verifyChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': '1' }), null);
});
