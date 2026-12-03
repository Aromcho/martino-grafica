import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Vocabulario del rubro: ayuda a que la transcripción escriba bien las palabras del taller */
const CONTEXTO = 'Mensaje de un cliente a un taller de cartelería y gráfica en Villa Gesell, Argentina: calcos, ploteo, vinilo, lona, cartel, letras corpóreas, remeras, tarjetas, cubre patente, seña, transferencia.';
const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

export type Transcripcion = { ok: true; text: string; engine: 'whisper-local' | 'groq' } | { ok: false; reason: 'ilegible' | 'sin_servicio' };

/**
 * Pasa un audio a texto. Primero con el Whisper del propio servidor (services/transcriptor, TRANSCRIPTOR_URL);
 * si no está o no responde, con Groq (GROQ_API_KEY), si se configuró. Claude no recibe audio: por eso este paso aparte.
 */
@Injectable()
export class TranscriberService {
  private readonly logger = new Logger('WhatsApp · audios');
  private readonly local?: { url: string; token: string };
  private readonly groqKey?: string;

  constructor(config: ConfigService) {
    const url = config.get<string>('TRANSCRIPTOR_URL')?.trim().replace(/\/+$/, '');
    const token = config.get<string>('TRANSCRIPTOR_TOKEN')?.trim();
    if (url && token) this.local = { url, token };
    this.groqKey = config.get<string>('GROQ_API_KEY')?.trim() || undefined;
  }

  get configured() {
    return !!this.local || !!this.groqKey;
  }

  /** Para la pantalla de ajustes: qué está pasando los audios a texto */
  get engines() {
    return [this.local && 'whisper-local', this.groqKey && 'groq'].filter(Boolean) as string[];
  }

  async transcribe(audio: Buffer, mime = 'application/octet-stream', name = 'audio.ogg'): Promise<Transcripcion> {
    if (this.local) {
      try {
        const res = await fetch(`${this.local.url}/transcribir?idioma=es`, {
          method: 'POST',
          headers: { authorization: `Bearer ${this.local.token}`, 'content-type': mime || 'application/octet-stream' },
          body: new Uint8Array(audio),
          signal: AbortSignal.timeout(180_000),
        });
        if (res.ok) return { ok: true, text: String(((await res.json()) as { text?: unknown }).text ?? '').trim(), engine: 'whisper-local' };
        if (res.status === 422 || res.status === 413) return { ok: false, reason: 'ilegible' };
        this.logger.warn(`El transcriptor del servidor respondió ${res.status}`);
      } catch (err) {
        this.logger.warn(`El transcriptor del servidor no respondió: ${(err as Error).message}`);
      }
    }
    if (this.groqKey) {
      try {
        const form = new FormData();
        form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), name);
        form.append('model', 'whisper-large-v3-turbo');
        form.append('language', 'es');
        form.append('response_format', 'json');
        form.append('prompt', CONTEXTO);
        const res = await fetch(GROQ_URL, { method: 'POST', headers: { authorization: `Bearer ${this.groqKey}` }, body: form, signal: AbortSignal.timeout(90_000) });
        if (res.ok) return { ok: true, text: String(((await res.json()) as { text?: unknown }).text ?? '').trim(), engine: 'groq' };
        if (res.status === 400 || res.status === 413) return { ok: false, reason: 'ilegible' };
        this.logger.warn(`Groq respondió ${res.status}: ${(await res.text()).slice(0, 200)}`);
      } catch (err) {
        this.logger.warn(`Groq no respondió: ${(err as Error).message}`);
      }
    }
    return { ok: false, reason: 'sin_servicio' };
  }
}
