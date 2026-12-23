// ============================================================
// Agenda · pure schedule math (no I/O, no database).
//
// Everything here is deterministic so it can be unit-tested:
// timezone conversion, work-hour validation, free-slot search,
// service matching and the selection of slots to offer a caller.
// The database-backed parts live in `./service.ts`.
// ============================================================

export interface WorkRange {
  /** 0 = Sunday … 6 = Saturday (matches Date#getUTCDay). */
  day: number;
  /** Local wall-clock time, "HH:MM". */
  start: string;
  /** Local wall-clock time, "HH:MM". */
  end: string;
}

export interface AgendaService {
  id?: string;
  name: string;
  durationMin: number;
  isActive?: boolean;
}

export interface BusyInterval {
  startsAt: string | Date;
  endsAt: string | Date;
}

export interface Slot {
  startsAt: string;
  endsAt: string;
  localDate: string;
  localTime: string;
  weekday: number;
}

export interface SlotsForDayInput {
  /** Business-local calendar date, "YYYY-MM-DD". */
  date: string;
  timezone: string;
  workHours: WorkRange[];
  durationMin: number;
  busy: BusyInterval[];
  now: Date;
  minNoticeMin: number;
  slotStepMin: number;
}

export const DEFAULT_TIMEZONE = 'America/Mexico_City';
export const DEFAULT_SERVICE_NAME = 'Consulta';
export const DEFAULT_SERVICE_DURATION_MIN = 30;

/** Monday–Friday 09:00–18:00, Saturday 09:00–14:00, Sunday closed. */
export const DEFAULT_WORK_HOURS: WorkRange[] = [
  ...[1, 2, 3, 4, 5].map((day) => ({ day, start: '09:00', end: '18:00' })),
  { day: 6, start: '09:00', end: '14:00' },
];

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MS_DAY = 86_400_000;

function parseDateParts(date: string): [number, number, number] | null {
  const m = DATE_RE.exec(date);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return [year, month, day];
}

export function isValidDateString(date: string): boolean {
  return parseDateParts(date) !== null;
}

export function addDays(date: string, days: number): string {
  const parts = parseDateParts(date);
  if (!parts) throw new Error(`Invalid date: ${date}`);
  const [year, month, day] = parts;
  const d = new Date(Date.UTC(year, month - 1, day) + days * MS_DAY);
  return d.toISOString().slice(0, 10);
}

/** Inclusive list of calendar dates. Returns [] for an invalid range. */
export function dateRange(from: string, to: string): string[] {
  if (!isValidDateString(from) || !isValidDateString(to)) return [];
  if (from > to) return [];
  const out: string[] = [];
  let cursor = from;
  // The guard is a safety net; callers cap the range before calling.
  for (let i = 0; i < 400 && cursor <= to; i++) {
    out.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return out;
}

function weekdayForDate(date: string): number {
  const parts = parseDateParts(date);
  if (!parts) return -1;
  const [year, month, day] = parts;
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function wallParts(date: Date, timezone: string) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts: Record<string, string> = {};
  for (const p of dtf.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** Milliseconds that local wall-clock time is ahead of UTC at `date`. */
function timeZoneOffsetMs(date: Date, timezone: string): number {
  const p = wallParts(date, timezone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  // Drop sub-second precision from both sides so this is a pure offset.
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function formatLocalDateTime(
  date: Date,
  timezone: string
): { date: string; time: string; weekday: number } {
  const p = wallParts(date, timezone);
  const isoDate = `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  return {
    date: isoDate,
    time: `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`,
    weekday: new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay(),
  };
}

/** Interpret "YYYY-MM-DD HH:MM" in `timezone` and return the UTC instant. */
export function localDateTimeToUtc(
  date: string,
  time: string,
  timezone: string
): Date {
  const dp = parseDateParts(date);
  const tm = TIME_RE.exec(time);
  if (!dp || !tm) throw new Error(`Invalid local date/time: ${date} ${time}`);
  const [year, month, day] = dp;
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  const first = timeZoneOffsetMs(new Date(wallAsUtc), timezone);
  let candidate = wallAsUtc - first;
  const second = timeZoneOffsetMs(new Date(candidate), timezone);
  if (second !== first) candidate = wallAsUtc - second;
  return new Date(candidate);
}

export function hmToMinutes(value: string): number | null {
  const m = TIME_RE.exec(value);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function words(text: string): Set<string> {
  const cleaned = text.replace(/[^\p{L}\p{N}]+/gu, ' ');
  return new Set(cleaned.split(' ').filter((w) => w.length >= 4));
}

/**
 * Pick a service from the catalog for the free-text service the caller
 * (or the model) said. Falls back to the spoken name with 30 minutes
 * instead of failing the appointment.
 */
export function resolveService(
  requested: string | null | undefined,
  services: AgendaService[]
): { name: string; durationMin: number } {
  const list = services.filter(
    (s) => s && s.name?.trim() && Number.isFinite(s.durationMin) && s.durationMin > 0
  );
  const clean = (requested ?? '').trim();
  if (!clean) {
    if (list[0]) return { name: list[0].name, durationMin: list[0].durationMin };
    return { name: DEFAULT_SERVICE_NAME, durationMin: DEFAULT_SERVICE_DURATION_MIN };
  }
  const wanted = normalizeText(clean);
  for (const s of list) {
    if (normalizeText(s.name) === wanted) {
      return { name: s.name, durationMin: s.durationMin };
    }
  }
  if (wanted.length >= 4) {
    for (const s of list) {
      const name = normalizeText(s.name);
      if (wanted.includes(name) || name.includes(wanted)) {
        return { name: s.name, durationMin: s.durationMin };
      }
    }
  }
  const wantedWords = words(wanted);
  if (wantedWords.size > 0) {
    const scored = list.map((s) => {
      const serviceWords = words(normalizeText(s.name));
      let overlap = 0;
      for (const w of wantedWords) if (serviceWords.has(w)) overlap++;
      return { s, overlap };
    });
    const best = Math.max(...scored.map((x) => x.overlap));
    if (best > 0) {
      const winners = scored.filter((x) => x.overlap === best);
      if (winners.length === 1) {
        return {
          name: winners[0].s.name,
          durationMin: winners[0].s.durationMin,
        };
      }
    }
  }
  return { name: clean.slice(0, 120), durationMin: DEFAULT_SERVICE_DURATION_MIN };
}

/** Keep only well-formed work ranges with a positive span. */
export function validateWorkHours(input: unknown): WorkRange[] {
  if (!Array.isArray(input)) return [];
  const out: WorkRange[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const d = (item as { day?: unknown }).day;
    const s = (item as { start?: unknown }).start;
    const e = (item as { end?: unknown }).end;
    if (typeof d !== 'number' || !Number.isInteger(d) || d < 0 || d > 6) continue;
    if (typeof s !== 'string' || typeof e !== 'string') continue;
    if (!TIME_RE.test(s) || !TIME_RE.test(e)) continue;
    if ((hmToMinutes(e) ?? 0) <= (hmToMinutes(s) ?? 0)) continue;
    const key = `${d}|${s}|${e}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ day: d, start: s, end: e });
  }
  return out.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
}

function toMs(value: string | Date): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

export function slotsForDay(input: SlotsForDayInput): Slot[] {
  const {
    date,
    timezone,
    workHours,
    durationMin,
    busy,
    now,
    minNoticeMin,
    slotStepMin,
  } = input;
  if (!isValidDateString(date)) return [];
  if (!Number.isFinite(durationMin) || durationMin <= 0) return [];
  if (!Number.isFinite(slotStepMin) || slotStepMin <= 0) return [];
  const weekday = weekdayForDate(date);
  if (weekday < 0) return [];
  const ranges = workHours.filter((r) => r.day === weekday);
  if (ranges.length === 0) return [];

  const durationMs = durationMin * 60_000;
  const stepMs = slotStepMin * 60_000;
  const earliest = now.getTime() + Math.max(0, minNoticeMin) * 60_000;
  const busyMs = busy
    .map((b) => ({ start: toMs(b.startsAt), end: toMs(b.endsAt) }))
    .filter((b) => Number.isFinite(b.start) && Number.isFinite(b.end) && b.end > b.start);

  const slots: Slot[] = [];
  for (const range of [...ranges].sort((a, b) => a.start.localeCompare(b.start))) {
    const startMs = localDateTimeToUtc(date, range.start, timezone).getTime();
    const endMs = localDateTimeToUtc(date, range.end, timezone).getTime();
    if (!(endMs > startMs)) continue;
    for (let cursor = startMs; cursor + durationMs <= endMs; cursor += stepMs) {
      if (cursor < earliest) continue;
      const slotEnd = cursor + durationMs;
      const overlaps = busyMs.some((b) => cursor < b.end && slotEnd > b.start);
      if (overlaps) continue;
      const local = formatLocalDateTime(new Date(cursor), timezone);
      slots.push({
        startsAt: new Date(cursor).toISOString(),
        endsAt: new Date(slotEnd).toISOString(),
        localDate: local.date,
        localTime: local.time,
        weekday: local.weekday,
      });
    }
  }
  slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return slots;
}

/**
 * Choose which of the free slots to show a caller. With a preferred
 * time, the closest ones win; without it, slots are spread round-robin
 * across the available days so a whole week isn't hidden behind the
 * first morning.
 */
export function selectOfferSlots(
  slots: Slot[],
  limit: number,
  preferredTime?: string | null
): Slot[] {
  if (!Number.isFinite(limit)) return [];
  const take = Math.floor(limit);
  if (take <= 0 || slots.length === 0) return [];
  const sorted = [...slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  if (take >= sorted.length) return sorted;

  const preferred = preferredTime ? hmToMinutes(preferredTime) : null;
  if (preferred !== null) {
    return [...sorted]
      .sort((a, b) => {
        const da = Math.abs((hmToMinutes(a.localTime) ?? 0) - preferred);
        const db = Math.abs((hmToMinutes(b.localTime) ?? 0) - preferred);
        return da - db || a.startsAt.localeCompare(b.startsAt);
      })
      .slice(0, take)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  const byDay = new Map<string, Slot[]>();
  for (const s of sorted) {
    const list = byDay.get(s.localDate);
    if (list) list.push(s);
    else byDay.set(s.localDate, [s]);
  }
  const days = [...byDay.keys()].sort();
  const picked: Slot[] = [];
  while (picked.length < take) {
    let added = false;
    for (const day of days) {
      if (picked.length >= take) break;
      const next = byDay.get(day)?.shift();
      if (next) {
        picked.push(next);
        added = true;
      }
    }
    if (!added) break;
  }
  return picked.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}
