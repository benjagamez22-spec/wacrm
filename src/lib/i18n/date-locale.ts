import type { Locale } from 'date-fns';
import { formatDistanceToNow } from 'date-fns';
import { enUS, es, ko } from 'date-fns/locale';

/** Maps the app locale to the date-fns locale used by its formatters. */
export function dateFnsLocale(locale: string): Locale {
  const normalized = locale.toLowerCase();
  if (normalized.startsWith('es')) return es;
  if (normalized.startsWith('ko')) return ko;
  return enUS;
}

/** Human relative time for timestamps displayed outside date-fns-aware code. */
export function formatRelativeDate(
  iso: string | null | undefined,
  locale: string,
  neverLabel: string
): string {
  if (!iso) return neverLabel;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return neverLabel;
  return formatDistanceToNow(date, {
    addSuffix: true,
    locale: dateFnsLocale(locale),
  });
}
