import { getRequestConfig } from 'next-intl/server';

function mergeMessages(
  base: Record<string, unknown>,
  override: Record<string, unknown>
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const existing = result[key];
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      existing &&
      typeof existing === 'object' &&
      !Array.isArray(existing)
    ) {
      result[key] = mergeMessages(
        existing as Record<string, unknown>,
        value as Record<string, unknown>
      );
    } else {
      result[key] = value;
    }
  }
  return result;
}

export default getRequestConfig(async () => {
  // Read the locale from the environment, defaulting to 'en'.
  const locale = process.env.NEXT_PUBLIC_APP_LOCALE || 'en';
  const english = (await import('../../messages/en.json')).default as Record<
    string,
    unknown
  >;

  let messages = english;
  if (locale !== 'en') {
    try {
      const localized = (await import(`../../messages/${locale}.json`))
        .default as Record<string, unknown>;
      // A locale file can lag behind the English catalog. Merge over
      // English so a missing key degrades gracefully instead of breaking
      // the request with a missing-message error.
      messages = mergeMessages(english, localized);
    } catch {
      // Keep the English fallback if the requested catalog does not exist.
    }
  }

  return {
    locale,
    messages,
  };
});
