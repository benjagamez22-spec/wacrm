import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { syncGoogleAccount } from '@/lib/agenda/google-sync';

export const dynamic = 'force-dynamic';

/**
 * POST /api/integrations/google-calendar/sync (admin session)
 * Manual "Sync now": pushes pending appointments and pulls Google changes
 * for the caller's account.
 */
export async function POST() {
  try {
    const ctx = await requireRole('admin');
    const summary = await syncGoogleAccount(ctx.accountId);
    if (summary.skipped && summary.reason === 'not_connected') {
      return NextResponse.json(
        { error: 'Google Calendar is not connected for this account.' },
        { status: 409 }
      );
    }
    if (summary.skipped && summary.reason === 'not_configured') {
      return NextResponse.json(
        { error: 'Google Calendar OAuth is not configured on this server.' },
        { status: 503 }
      );
    }
    return NextResponse.json({ data: summary });
  } catch (error) {
    if (error instanceof Error) {
      console.error('[google-calendar] manual sync failed:', error.message);
      return NextResponse.json(
        { error: error.message.slice(0, 300) },
        { status: 500 }
      );
    }
    return toErrorResponse(error);
  }
}
