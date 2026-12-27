// Customer-facing text can include messages returned by upstream providers.
// Replace internal vendor names before such messages reach a clinic user.
const PROVIDER_PHRASES: Array<[RegExp, string]> = [
  [/\bMeta WhatsApp Manager\b/g, 'WhatsApp Manager'],
  [/\bMeta Business Manager\b/g, 'WhatsApp Business Manager'],
  [/\bMeta API\b/g, 'WhatsApp API'],
  [/\bMeta\b/g, 'WhatsApp'],
  [/\bOpenAI\b/gi, 'el proveedor de IA'],
  [/\bAnthropic\b/gi, 'el proveedor de IA'],
  [/\bRetell\b/gi, 'el proveedor de voz'],
  [/\bZernio\b/gi, 'el proveedor de mensajería'],
  [/\bSupabase\b/gi, 'el servicio de autenticación'],
  [/\bWacrm\b/gi, 'CRM'],
];

export function sanitizeCustomerText(value: string): string {
  let out = value;
  for (const [pattern, replacement] of PROVIDER_PHRASES) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\bWhatsApp\b/g, 'WhatsApp');
}
