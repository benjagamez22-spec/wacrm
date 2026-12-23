// ============================================================
// GET /api/voice/retell  (session, admin+)
//
// Non-secret Retell voice configuration of the caller's account.
// Creating/updating it is POST /api/voice/retell/provision.
// ============================================================

import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { getVoiceAgent } from '@/lib/voice/agent-setup';

export async function GET() {
  try {
    const ctx = await requireRole('admin');
    const row = await getVoiceAgent(ctx.supabase, ctx.accountId);
    if (!row) return NextResponse.json({ data: { connected: false } });
    return NextResponse.json({
      data: {
        connected: true,
        provider: row.provider,
        agent_id: row.agent_id,
        llm_id: row.llm_id,
        agent_name: row.agent_name,
        clinic_name: row.clinic_name,
        language: row.language,
        voice_id: row.voice_id,
        phone_number: row.phone_number,
        transfer_number: row.transfer_number,
        greeting: row.greeting,
        is_active: row.is_active,
        provisioned_at: row.provisioned_at,
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
