import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { GoogleApiError } from '@/lib/google-calendar/api';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { disconnectGoogleConnection } from '@/lib/google-calendar/oauth';
import {
  GoogleCalendarSwitchError,
  switchGoogleCalendar,
} from '@/lib/agenda/google-sync';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/integrations/google-calendar/connection (admin session)
 * Removes the encrypted token. Events already copied to Google stay there;
 * imported Google blocks are removed from the local agenda.
 */
export async function DELETE() {
  try {
    const ctx = await requireRole('admin');
    await disconnectGoogleConnection(supabaseAdmin(), ctx.accountId);
    return NextResponse.json({ data: { connected: false } });
  } catch (error) {
    return toErrorResponse(error);
  }
}

/**
 * PATCH /api/integrations/google-calendar/connection (admin session)
 * Switches the connected calendar. Active future appointments are moved
 * to the new calendar; imported busy blocks from the old calendar are
 * removed and the new calendar is synced.
 */
export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole('admin');
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'El cuerpo debe ser JSON válido.' },
        { status: 400 }
      );
    }
    const calendarId =
      body &&
      typeof body === 'object' &&
      !Array.isArray(body) &&
      typeof (body as Record<string, unknown>).calendar_id === 'string'
        ? ((body as Record<string, unknown>).calendar_id as string).trim()
        : '';
    if (!calendarId) {
      return NextResponse.json({ error: 'Falta calendar_id.' }, { status: 400 });
    }
    const result = await switchGoogleCalendar(ctx.accountId, calendarId);
    return NextResponse.json({ data: result });
  } catch (error) {
    if (error instanceof GoogleCalendarSwitchError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    if (error instanceof GoogleApiError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    return toErrorResponse(error);
  }
}
