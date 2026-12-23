import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { disconnectGoogleConnection } from '@/lib/google-calendar/oauth';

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
