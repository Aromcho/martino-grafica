export const STORE_TZ = 'America/Argentina/Buenos_Aires';

/** Devuelve { weekday 0-6, minutes desde medianoche, ymd } en la zona horaria del taller */
export function nowInStoreTz(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: STORE_TZ,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    weekday: weekdays[get('weekday')] ?? 0,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
    ymd: `${get('year')}-${get('month')}-${get('day')}`,
    month: Number(get('month')),
    day: Number(get('day')),
  };
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
}

/** true si es un día real del calendario con formato YYYY-MM-DD (2026-02-30 no lo es) */
export function isYmd(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Suma (o resta) días a un YYYY-MM-DD */
export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Días que van de `a` a `b` (negativo si `b` es anterior) */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

/** Las 00:00 de ese día en el taller. Argentina no cambia la hora: siempre UTC-3 */
export const dayStart = (ymd: string) => new Date(`${ymd}T00:00:00-03:00`);
