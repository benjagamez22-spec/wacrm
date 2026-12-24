import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { listGoogleCalendars } from '@/lib/google-calendar/api';
import {
  getActiveGoogleConnection,
  getGoogleAccessTokenForConnection,
} from '@/lib/google-calendar/oauth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/integrations/google-calendar/calendars (admin session)
 * Lists the writable calendars of the connected Google account.
 */
export async function GET() {
  try {
    const ctx = await requireRole('admin');
    const db = supabaseAdmin();
    const connection = await getActiveGoogleConnection(db, ctx.accountId);
    if (!connection) {
      return NextResponse.json(
        { error: 'Google Calendar is not connected.' },
        { status: 409 }
      );
    }
    const token = await getGoogleAccessTokenForConnection(db, connection);
    const calendars = await listGoogleCalendars(token);
    return NextResponse.json({
      data: {
        calendars: calendars.map((calendar) => ({
          id: calendar.id,
          summary: calendar.summary ?? calendar.id,
          primary: Boolean(calendar.primary),
          access_role: calendar.accessRole ?? null,
          timezone: calendar.timeZone ?? null,
        })),
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
