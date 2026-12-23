import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createGoogleOAuthState,
  verifyGoogleOAuthState,
} from './oauth';

describe('Google OAuth state', () => {
  const previousKey = process.env.ENCRYPTION_KEY;

  beforeAll(() => {
    process.env.ENCRYPTION_KEY = 'test-encryption-key-for-oauth-state';
  });

  afterAll(() => {
    if (previousKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = previousKey;
  });

  it('round-trips the account, user, nonce and redirect URI', () => {
    const { state, nonce } = createGoogleOAuthState(
      'account-1',
      'user-1',
      'https://crm.example.com/api/integrations/google-calendar/callback'
    );
    const payload = verifyGoogleOAuthState(state);
    expect(payload).not.toBeNull();
    expect(payload?.accountId).toBe('account-1');
    expect(payload?.userId).toBe('user-1');
    expect(payload?.nonce).toBe(nonce);
    expect(payload?.redirectUri).toBe(
      'https://crm.example.com/api/integrations/google-calendar/callback'
    );
  });

  it('rejects a tampered payload or signature', () => {
    const { state } = createGoogleOAuthState('account-1', 'user-1', 'https://crm.example.com/callback');
    const [body, signature] = state.split('.');
    expect(verifyGoogleOAuthState(`${body}x.${signature}`)).toBeNull();
    expect(verifyGoogleOAuthState(`${body}.${'x'.repeat(signature.length)}`)).toBeNull();
  });

  it('rejects malformed states', () => {
    expect(verifyGoogleOAuthState(null)).toBeNull();
    expect(verifyGoogleOAuthState('not-a-state')).toBeNull();
    expect(verifyGoogleOAuthState('a.b.c')).toBeNull();
  });
});
