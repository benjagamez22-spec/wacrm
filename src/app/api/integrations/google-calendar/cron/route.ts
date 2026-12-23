import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

import { syncGoogleAccount } from '@/lib/agenda/google-sync';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { listActiveGoogleConnectionAccounts } from '@/lib/google-calendar/oauth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/integrations/google-calendar/cron
 * Periodic bidirectional sync for every active connection.
 * Auth: same shared secret as the other cron routes (x-cron-secret).
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET;
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 });
  }
  const supplied = request.headers.get('x-cron-secret') ?? '';
  const suppliedBuf = Buffer.from(supplied);
  const expectedBuf = Buffer.from(expected);
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const db = supabaseAdmin();
    const accounts = await listActiveGoogleConnectionAccounts(db);
    const results: Array<{
      account_id: string;
      ok: boolean;
      pushed?: number;
      pulled?: number;
      blocks?: number;
      error?: string;
    }> = [];

    for (const accountId of accounts) {
      try {
        const summary = await syncGoogleAccount(accountId);
        results.push({
          account_id: accountId,
          ok: true,
          pushed: summary.pushed,
          pulled: summary.pulled,
          blocks: summary.blocksUpserted,
        });
      } catch (error) {
        results.push({
          account_id: accountId,
          ok: false,
          error: error instanceof Error ? error.message.slice(0, 200) : 'sync error',
        });
      }
    }

    return NextResponse.json({
      accounts: accounts.length,
      ok: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      results,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'cron failed' },
      { status: 500 }
    );
  }
}
