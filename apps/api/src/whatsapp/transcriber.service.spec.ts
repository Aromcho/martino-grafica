import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { ConfigService } from '@nestjs/config';
import { TranscriberService } from './transcriber.service';

const config = (env: Record<string, string>) => ({ get: (k: string) => env[k] }) as unknown as ConfigService;
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const audio = Buffer.from('OggS-audio-de-prueba');
const LOCAL = { TRANSCRIPTOR_URL: 'http://127.0.0.1:4021/', TRANSCRIPTOR_TOKEN: 'clave-del-transcriptor-0123456789' };

describe('TranscriberService', () => {
  it('sin nada configurado no llama a nadie', async () => {
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return new Response('{}');
    }) as typeof fetch;
    const t = new TranscriberService(config({}));
    assert.equal(t.configured, false);
    assert.deepEqual(t.engines, []);
    assert.deepEqual(await t.transcribe(audio), { ok: false, reason: 'sin_servicio' });
    assert.equal(called, false);
  });

  it('usa el Whisper del servidor con su clave y manda el audio tal cual', async () => {
    let sent: { url: string; init: RequestInit } | undefined;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(JSON.stringify({ text: ' Hola, necesito 100 calcos. ', duracion: 4.2 }));
    }) as typeof fetch;
    const t = new TranscriberService(config(LOCAL));
    assert.deepEqual(t.engines, ['whisper-local']);
    assert.deepEqual(await t.transcribe(audio, 'audio/ogg'), { ok: true, text: 'Hola, necesito 100 calcos.', engine: 'whisper-local' });
    assert.equal(sent?.url, 'http://127.0.0.1:4021/transcribir?idioma=es');
    const h = sent?.init.headers as Record<string, string>;
    assert.equal(h.authorization, 'Bearer clave-del-transcriptor-0123456789');
    assert.equal(h['content-type'], 'audio/ogg');
    assert.deepEqual(Buffer.from(sent?.init.body as Uint8Array), audio);
  });

  it('audio que no se puede leer: lo dice, no prueba con otro servicio', async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      calls.push(url);
      return new Response('{"error":"No se pudo leer el audio"}', { status: 422 });
    }) as typeof fetch;
    const t = new TranscriberService(config({ ...LOCAL, GROQ_API_KEY: 'gsk_x' }));
    assert.deepEqual(await t.transcribe(audio), { ok: false, reason: 'ilegible' });
    assert.equal(calls.length, 1);
  });

  it('si el del servidor está caído y hay Groq, usa Groq', async () => {
    const calls: string[] = [];
    let form: FormData | undefined;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push(url);
      if (url.startsWith('http://127.0.0.1')) throw new Error('connect ECONNREFUSED');
      form = init.body as FormData;
      return new Response(JSON.stringify({ text: 'Quiero un cartel' }));
    }) as typeof fetch;
    const t = new TranscriberService(config({ ...LOCAL, GROQ_API_KEY: 'gsk_x' }));
    assert.deepEqual(await t.transcribe(audio, 'audio/ogg', 'nota.ogg'), { ok: true, text: 'Quiero un cartel', engine: 'groq' });
    assert.deepEqual(calls, ['http://127.0.0.1:4021/transcribir?idioma=es', 'https://api.groq.com/openai/v1/audio/transcriptions']);
    assert.equal(form?.get('model'), 'whisper-large-v3-turbo');
    assert.equal(form?.get('language'), 'es');
    assert.equal((form?.get('file') as File).name, 'nota.ogg');
  });

  it('si no responde ninguno: sin servicio', async () => {
    globalThis.fetch = (async () => new Response('caído', { status: 502 })) as typeof fetch;
    assert.deepEqual(await new TranscriberService(config(LOCAL)).transcribe(audio), { ok: false, reason: 'sin_servicio' });
  });
});
