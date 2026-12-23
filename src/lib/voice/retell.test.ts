import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyRetellSignature } from './retell';

const KEY = 'retell-test-key';

function sign(body: string, timestampMs: number, key = KEY): string {
  const digest = createHmac('sha256', key)
    .update(body + String(timestampMs))
    .digest('hex');
  return `v=${timestampMs},d=${digest}`;
}

describe('verifyRetellSignature', () => {
  const now = 1_800_000_000_000;
  const body = JSON.stringify({ event: 'call_ended', call: { call_id: 'call-1' } });

  it('accepts a correctly signed, fresh request', () => {
    expect(verifyRetellSignature(body, sign(body, now), KEY, now)).toBe(true);
  });

  it('rejects a body that was changed after signing', () => {
    expect(
      verifyRetellSignature(body + ' ', sign(body, now), KEY, now)
    ).toBe(false);
  });

  it('rejects a signature made with another key', () => {
    expect(
      verifyRetellSignature(body, sign(body, now, 'other-key'), KEY, now)
    ).toBe(false);
  });

  it('rejects a stale signature', () => {
    const stale = now - 6 * 60 * 1000;
    expect(verifyRetellSignature(body, sign(body, stale), KEY, now)).toBe(false);
  });

  it('rejects missing or malformed headers', () => {
    expect(verifyRetellSignature(body, null, KEY, now)).toBe(false);
    expect(verifyRetellSignature(body, 'nope', KEY, now)).toBe(false);
    expect(verifyRetellSignature(body, 'v=abc,d=def', KEY, now)).toBe(false);
  });
});
