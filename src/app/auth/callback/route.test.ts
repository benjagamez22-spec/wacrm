import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  verifyOtp: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      exchangeCodeForSession: mocks.exchangeCodeForSession,
      verifyOtp: mocks.verifyOtp,
    },
  })),
}));

import { GET } from './route';

const BASE = 'https://crm.agencia737.com';
const callback = (query = '') =>
  GET(new Request(`${BASE}/auth/callback${query}`));

describe('GET /auth/callback', () => {
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    mocks.exchangeCodeForSession.mockReset();
    mocks.verifyOtp.mockReset();
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null });
    mocks.verifyOtp.mockResolvedValue({ error: null });
  });

  it('exchanges a PKCE code and redirects to next', async () => {
    const res = await callback('?code=abc&next=/reset-password');

    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`${BASE}/reset-password`);
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith('abc');
  });

  it('keeps an invited signup on its join path', async () => {
    const res = await callback('?code=abc&next=%2Fjoin%2Ftoken-123');

    expect(res.headers.get('location')).toBe(`${BASE}/join/token-123`);
  });

  it('redirects to the reset page when the code exchange fails', async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({
      error: { message: 'bad code' },
    });

    const res = await callback('?code=bad&next=/reset-password');

    expect(res.headers.get('location')).toBe(`${BASE}/reset-password`);
  });

  it('redirects to the reset page without a code', async () => {
    const res = await callback();

    expect(res.headers.get('location')).toBe(`${BASE}/reset-password`);
    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('rejects an absolute or protocol-relative next target', async () => {
    const res = await callback('?code=abc&next=//evil.example');

    expect(res.headers.get('location')).toBe(`${BASE}/reset-password`);
  });

  it('verifies a recovery token_hash link', async () => {
    const res = await callback('?token_hash=hash-123&type=recovery');

    expect(mocks.verifyOtp).toHaveBeenCalledWith({
      token_hash: 'hash-123',
      type: 'recovery',
    });
    expect(res.headers.get('location')).toBe(`${BASE}/reset-password`);
  });
});
