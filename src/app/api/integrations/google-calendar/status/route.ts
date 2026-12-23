import { NextResponse } from 'next/server';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { hasMinRole } from '@/lib/auth/roles';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getGoogleCalendarStatus } from '@/lib/google-calendar/oauth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/integrations/google-calendar/status
 * Safe connection metadata for the Agenda card. No credentials.
 */
export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const status = await getGoogleCalendarStatus(supabaseAdmin(), ctx.accountId);
    return NextResponse.json({
      data: {
        ...status,
        can_manage: hasMinRole(ctx.role, 'admin'),
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
