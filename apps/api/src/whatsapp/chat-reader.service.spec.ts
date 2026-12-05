import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildChat } from './chat-reader.service';

const at = (iso: string) => new Date(iso);

test('la charla queda con hora del taller, quién habla y los audios pasados a texto', () => {
  const chat = buildChat([
    { direction: 'IN', type: 'text', text: 'Hola!\nMe hacés  2 calcos?', transcript: null, sentAt: at('2026-12-04T13:15:00Z') },
    { direction: 'OUT', type: 'text', text: 'Sí, $25.000', transcript: null, sentAt: at('2026-12-04T13:20:00Z') },
    { direction: 'IN', type: 'audio', text: null, transcript: 'dale hacelo para el viernes', sentAt: at('2026-12-04T13:22:00Z') },
    { direction: 'IN', type: 'audio', text: null, transcript: '', sentAt: at('2026-12-04T13:23:00Z') },
    { direction: 'IN', type: 'audio', text: null, transcript: null, sentAt: at('2026-12-04T13:24:00Z') },
    { direction: 'IN', type: 'image', text: 'el logo', transcript: null, sentAt: at('2026-12-05T02:59:00Z') },
    { direction: 'OUT', type: 'document', text: null, transcript: null, sentAt: at('2026-12-05T03:00:00Z') },
  ]);
  assert.equal(
    chat,
    [
      '[04/12 10:15] Cliente: Hola! Me hacés 2 calcos?',
      '[04/12 10:20] Taller: Sí, $25.000',
      '[04/12 10:22] Cliente: (audio) dale hacelo para el viernes',
      '[04/12 10:23] Cliente: (audio sin voz)',
      '[04/12 10:24] Cliente: (audio que no se pudo pasar a texto)',
      '[04/12 23:59] Cliente: (foto) el logo',
      '[05/12 00:00] Taller: (archivo)',
    ].join('\n'),
  );
});

test('las fotos que ve la IA llevan su número', () => {
  const chat = buildChat([
    { direction: 'IN', type: 'image', text: null, transcript: null, sentAt: at('2026-12-04T13:15:00Z'), imageNo: 1 },
    { direction: 'IN', type: 'image', text: 'comprobante', transcript: null, sentAt: at('2026-12-04T13:16:00Z'), imageNo: 2 },
  ]);
  assert.equal(chat, '[04/12 10:15] Cliente: (foto 1)\n[04/12 10:16] Cliente: (foto 2) comprobante');
});
