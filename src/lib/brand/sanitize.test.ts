import { describe, expect, it } from 'vitest';
import { sanitizeCustomerText } from './sanitize';

describe('sanitizeCustomerText', () => {
  it('removes internal provider names from upstream error text', () => {
    const message = sanitizeCustomerText(
      'Meta WhatsApp Manager, Retell, Zernio, Supabase, OpenAI, Anthropic and wacrm',
    );
    expect(message).not.toMatch(/\b(wacrm|retell|zernio|supabase|openai|anthropic|meta)\b/i);
    expect(message).toContain('WhatsApp');
    expect(message).not.toContain('WhatsApp WhatsApp');
  });
});
