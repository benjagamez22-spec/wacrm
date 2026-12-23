import { NextRequest, NextResponse } from 'next/server';

import { requireRole } from '@/lib/auth/account';
import { syncGoogleAccount } from '@/lib/agenda/google-sync';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_OAUTH_STATE_PATH,
  exchangeGoogleCode,
  saveGoogleConnection,
  verifyGoogleOAuthState,
} from '@/lib/google-calendar/oauth';

export const dynamic = 'force-dynamic';

function redirectToAgenda(
  request: NextRequest,
  params: Record<string, string>
): NextResponse {
  const url = new URL('/agenda', request.nextUrl.origin);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const response = NextResponse.redirect(url);
  response.headers.set('Cache-Control', 'no-store');
  response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: GOOGLE_OAUTH_STATE_PATH,
    maxAge: 0,
  });
  return response;
}

/**
 * GET /api/integrations/google-calendar/callback
 * Google redirects here with ?code&state. The state is verified against
 * its HMAC, the cookie nonce, and the logged-in admin's account/user.
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requireRole('admin');
    const params = request.nextUrl.searchParams;

    const oauthError = params.get('error');
    if (oauthError) {
      console.warn('[google-calendar] OAuth denied:', oauthError);
      return redirectToAgenda(request, {
        google: 'error',
        reason: oauthError === 'access_denied' ? 'denied' : 'oauth',
      });
    }

    const code = params.get('code');
    const state = params.get('state');
    const payload = verifyGoogleOAuthState(state);
    if (!code || !payload) {
      return redirectToAgenda(request, { google: 'error', reason: 'state' });
    }

    const nonce = request.cookies.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;
    if (!nonce || nonce !== payload.nonce) {
      return redirectToAgenda(request, { google: 'error', reason: 'state' });
    }
    if (payload.accountId !== ctx.accountId || payload.userId !== ctx.userId) {
      return redirectToAgenda(request, { google: 'error', reason: 'session' });
    }

    let tokens;
    try {
      tokens = await exchangeGoogleCode(code, payload.redirectUri);
    } catch (error) {
      console.error(
        '[google-calendar] token exchange failed:',
        error instanceof Error ? error.message : error
      );
      return redirectToAgenda(request, { google: 'error', reason: 'exchange' });
    }

    const db = supabaseAdmin();
    try {
      await saveGoogleConnection(db, ctx.accountId, ctx.userId, tokens);
    } catch (error) {
      console.error(
        '[google-calendar] saving connection failed:',
        error instanceof Error ? error.message : error
      );
      return redirectToAgenda(request, { google: 'error', reason: 'save' });
    }

    // First copy of the agenda. If it fails the connection is still
    // saved; the Agenda card exposes the error and "Sync now" retries.
    try {
      await syncGoogleAccount(ctx.accountId);
    } catch (error) {
      console.error(
        '[google-calendar] initial sync failed:',
        error instanceof Error ? error.message : error
      );
    }

    return redirectToAgenda(request, { google: 'connected' });
  } catch (error) {
    console.error(
      '[google-calendar] callback failed:',
      error instanceof Error ? error.message : error
    );
    return redirectToAgenda(request, { google: 'error', reason: 'callback' });
  }
}
