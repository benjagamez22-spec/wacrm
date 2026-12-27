import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Locale dictionaries are hand-maintained. English is the source of
// truth; src/i18n/request.ts deep-merges the selected locale over
// English so individual missing keys fall back to English at runtime.
// These tests still guard key parity for the fully translated locales
// so a missing key is treated as a deliberate translation gap.

const MESSAGES_DIR = join(process.cwd(), 'messages');
const SOURCE_LOCALE = 'en';
const TRANSLATED_LOCALES = ['es', 'ko'];

function loadKeys(locale: string): Set<string> {
  const raw = readFileSync(join(MESSAGES_DIR, `${locale}.json`), 'utf8');
  const out = new Set<string>();
  const walk = (node: unknown, path: string) => {
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      for (const [k, v] of Object.entries(node)) {
        walk(v, path ? `${path}.${k}` : k);
      }
      return;
    }
    out.add(path);
  };
  walk(JSON.parse(raw), '');
  return out;
}

describe('message catalogue parity', () => {
  const source = loadKeys(SOURCE_LOCALE);

  it.each(TRANSLATED_LOCALES)('%s.json covers every en.json key', (locale) => {
    const translated = loadKeys(locale);
    const missing = [...source].filter((k) => !translated.has(k)).sort();
    expect(missing, `${locale}.json is missing these keys`).toEqual([]);
  });

  it.each(TRANSLATED_LOCALES)('%s.json has no orphaned keys', (locale) => {
    const translated = loadKeys(locale);
    const orphaned = [...translated].filter((k) => !source.has(k)).sort();
    expect(orphaned, `${locale}.json has keys absent from en.json`).toEqual([]);
  });
});

describe('customer-facing message hygiene', () => {
  it.each([SOURCE_LOCALE, ...TRANSLATED_LOCALES])(
    '%s.json does not expose internal tool names',
    (locale) => {
      const raw = JSON.parse(
        readFileSync(join(MESSAGES_DIR, `${locale}.json`), 'utf8'),
      ) as unknown;
      const offenders: string[] = [];
      const walk = (node: unknown, path: string) => {
        if (node && typeof node === 'object' && !Array.isArray(node)) {
          for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
          return;
        }
        if (
          typeof node === 'string' &&
          /(wacrm|retell|zernio|supabase|openai|anthropic|\bmeta\b)/i.test(node)
        ) {
          offenders.push(`${path}: ${node}`);
        }
      };
      walk(raw, '');
      expect(offenders).toEqual([]);
    },
  );
});
