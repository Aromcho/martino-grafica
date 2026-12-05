import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { count, eq, gte, inArray, isNotNull, lt, max, sql } from 'drizzle-orm';
import { BusinessService } from '../business/business.service';
import { Database, InjectDb } from '../db/db.module';
import { waConversations, waMessages } from '../db/schema';
import { WHATSAPP_PROVIDER, type WhatsappProvider } from './providers/provider';
import { DEFAULT_WA_SETTINGS, waPhone, type IncomingMessage, type ParsedWebhook, type WhatsappSettings } from './whatsapp.types';

const SETTINGS_KEY = 'whatsapp';
/** Se espera a que la charla se calme antes de analizarla (cada mensaje nuevo vuelve a correr el reloj) */
const ANALYZE_DELAY_MS = Number(process.env.WA_ANALYZE_DELAY_MS) || 3 * 60_000;
const PURGE_EVERY_MS = 6 * 3600_000;
const clean = (list: unknown) => [...new Set((Array.isArray(list) ? list : []).map(waPhone).filter((n) => n.length >= 8))];

/**
 * Base de la lectura de WhatsApp: recibe los mensajes ya normalizados y los guarda por charla.
 * Todavía no arma pedidos: eso lo hace el analizador, que toma las charlas con `analyzeAfter` vencido.
 */
@Injectable()
export class WhatsappService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('WhatsApp');
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly business: BusinessService,
    @Inject(WHATSAPP_PROVIDER) readonly provider: WhatsappProvider,
  ) {}

  onApplicationBootstrap() {
    // Limpieza de mensajes viejos: al arrancar y cada 6 horas (sin frenar el apagado del proceso)
    void this.purge();
    this.timer = setInterval(() => void this.purge(), PURGE_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------------------------------------------------------------- ajustes
  async settings(): Promise<WhatsappSettings> {
    const saved = await this.business.getSetting<Partial<WhatsappSettings> | null>(SETTINGS_KEY, null);
    return this.normalize({ ...DEFAULT_WA_SETTINGS, ...(saved ?? {}) });
  }

  normalize(s: WhatsappSettings): WhatsappSettings {
    const days = Math.round(Number(s.retentionDays));
    return {
      enabled: s.enabled === true,
      excludedNumbers: clean(s.excludedNumbers),
      staffNumbers: clean(s.staffNumbers),
      retentionDays: Number.isFinite(days) ? Math.min(180, Math.max(1, days)) : DEFAULT_WA_SETTINGS.retentionDays,
      confirmPhrase: (typeof s.confirmPhrase === 'string' && s.confirmPhrase.trim().slice(0, 60)) || DEFAULT_WA_SETTINGS.confirmPhrase,
      digestTime: typeof s.digestTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.digestTime) ? s.digestTime : DEFAULT_WA_SETTINGS.digestTime,
      autoApply: s.autoApply !== false,
    };
  }

  async saveSettings(patch: Partial<WhatsappSettings>) {
    // Lo que no vino no se toca (el DTO trae los campos que faltan como undefined)
    const given = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<WhatsappSettings>;
    const next = this.normalize({ ...(await this.settings()), ...given });
    await this.business.setSetting(SETTINGS_KEY, next);
    // Un contacto que pasa a excluido deja de estar guardado
    if (next.excludedNumbers.length) await this.db.delete(waConversations).where(inArray(waConversations.phone, next.excludedNumbers));
    return next;
  }

  // ---------------------------------------------------------------- entrada de mensajes
  /** Guarda lo que trajo un aviso. Se puede repetir sin duplicar: cada mensaje entra una sola vez por su id. */
  async ingest(parsed: ParsedWebhook) {
    const result = { stored: 0, duplicated: 0, excluded: 0, edited: 0, revoked: 0, ignored: parsed.ignored, enabled: true };
    const settings = await this.settings();
    if (!settings.enabled) return { ...result, enabled: false, ignored: parsed.ignored + parsed.messages.length + parsed.edits.length + parsed.revoked.length };

    const excluded = new Set(settings.excludedNumbers);
    for (const m of parsed.messages) {
      if (excluded.has(m.phone)) result.excluded++;
      else if (await this.store(m)) result.stored++;
      else result.duplicated++;
    }
    for (const e of parsed.edits) {
      const rows = await this.db.update(waMessages).set({ text: e.text }).where(eq(waMessages.wamid, e.wamid)).returning({ id: waMessages.id });
      result.edited += rows.length;
    }
    if (parsed.revoked.length) {
      const rows = await this.db.delete(waMessages).where(inArray(waMessages.wamid, parsed.revoked)).returning({ id: waMessages.id });
      result.revoked += rows.length;
    }
    return result;
  }

  private async store(m: IncomingMessage): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [conv] = await tx
        .insert(waConversations)
        .values({ phone: m.phone, contactName: m.contactName ?? null })
        .onConflictDoUpdate({ target: waConversations.phone, set: { updatedAt: new Date(), ...(m.contactName ? { contactName: m.contactName } : {}) } })
        .returning({ id: waConversations.id });
      const inserted = await tx
        .insert(waMessages)
        .values({
          wamid: m.wamid,
          conversationId: conv.id,
          direction: m.direction,
          fromApp: m.fromApp,
          type: m.type,
          text: m.text?.slice(0, 8000) ?? null,
          mediaId: m.mediaId ?? null,
          mediaMime: m.mediaMime ?? null,
          contextWamid: m.contextWamid ?? null,
          sentAt: m.sentAt,
        })
        .onConflictDoNothing({ target: waMessages.wamid })
        .returning({ id: waMessages.id });
      if (!inserted.length) return false;
      await tx
        .update(waConversations)
        .set({
          lastMessageAt: sql`greatest(coalesce(${waConversations.lastMessageAt}, ${m.sentAt.toISOString()}::timestamptz), ${m.sentAt.toISOString()}::timestamptz)`,
          analyzeAfter: new Date(Date.now() + ANALYZE_DELAY_MS),
        })
        .where(eq(waConversations.id, conv.id));
      return true;
    });
  }

  // ---------------------------------------------------------------- limpieza y estado
  /** Borra los mensajes más viejos que la retención y las charlas que quedaron vacías */
  async purge() {
    try {
      const { retentionDays } = await this.settings();
      const limit = new Date(Date.now() - retentionDays * 86_400_000);
      const gone = await this.db.delete(waMessages).where(lt(waMessages.sentAt, limit)).returning({ id: waMessages.id });
      const empty = await this.db
        .delete(waConversations)
        .where(sql`not exists (select 1 from ${waMessages} where ${waMessages.conversationId} = ${waConversations.id})`)
        .returning({ id: waConversations.id });
      if (gone.length || empty.length) this.logger.log(`Limpieza: ${gone.length} mensajes de más de ${retentionDays} días y ${empty.length} charlas vacías`);
      return { messages: gone.length, conversations: empty.length };
    } catch (err) {
      this.logger.error(`No se pudo hacer la limpieza: ${(err as Error).message}`);
      return { messages: 0, conversations: 0 };
    }
  }

  /** Para la pantalla de ajustes: si está conectado y si están entrando mensajes */
  async status() {
    const dayAgo = new Date(Date.now() - 86_400_000);
    const [settings, [conv], [last], [recent], [pending]] = await Promise.all([
      this.settings(),
      this.db.select({ n: count() }).from(waConversations),
      this.db.select({ at: max(waMessages.sentAt) }).from(waMessages),
      this.db.select({ n: count() }).from(waMessages).where(gte(waMessages.sentAt, dayAgo)),
      this.db.select({ n: count() }).from(waConversations).where(isNotNull(waConversations.analyzeAfter)),
    ]);
    return {
      provider: this.provider.name,
      /** Faltan las credenciales del proveedor en el servidor */
      configured: this.provider.configured,
      settings,
      conversations: conv.n,
      lastMessageAt: last.at,
      messagesLast24h: recent.n,
      pendingAnalysis: pending.n,
    };
  }
}
