import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_OAUTH_STATE_PATH,
  buildGoogleAuthUrl,
  createGoogleOAuthState,
  getGoogleOAuthConfig,
} from '@/lib/google-calendar/oauth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/integrations/google-calendar/connect (admin session)
 * Starts the per-account OAuth flow. The signed state is bound to the
 * current account/user and to an HttpOnly nonce cookie.
 */
export async function GET() {
  try {
    const ctx = await requireRole('admin');
    const config = getGoogleOAuthConfig();
    const { state, nonce } = createGoogleOAuthState(
      ctx.accountId,
      ctx.userId,
      config.redirectUri
    );
    const response = NextResponse.redirect(
      buildGoogleAuthUrl(state, config.redirectUri)
    );
    response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, nonce, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: GOOGLE_OAUTH_STATE_PATH,
      maxAge: 10 * 60,
    });
    return response;
  } catch (error) {
    return toErrorResponse(error);
  }
}
