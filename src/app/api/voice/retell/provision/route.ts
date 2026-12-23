// ============================================================
// POST /api/voice/retell/provision  (session, admin+)
// GET  /api/voice/retell            (returns the non-secret config)
//
// Crea o actualiza el agente de Retell de la cuenta y guarda su llave
// cifrada. La llamada real la dispara un administrador desde el panel
// (o desde un script autenticado); el agente no se crea al vuelo.
// ============================================================

import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  VoiceError,
  getVoiceAgent,
  provisionVoiceAgent,
} from '@/lib/voice/agent-setup';

function asString(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new VoiceError('bad_request', 'Los campos de texto deben ser cadenas.', 400);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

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

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'El cuerpo debe ser JSON válido.' }, { status: 400 });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'El cuerpo debe ser un objeto JSON.' }, { status: 400 });
    }
    const input = body as Record<string, unknown>;
    const result = await provisionVoiceAgent(supabaseAdmin(), ctx.accountId, {
      apiKey: asString(input.api_key),
      agentName: asString(input.agent_name),
      clinicName: asString(input.clinic_name),
      voiceId: asString(input.voice_id),
      language: asString(input.language),
      greeting: asString(input.greeting),
      transferNumber: asString(input.transfer_number),
      timezone: asString(input.timezone),
      model: asString(input.model),
      userId: ctx.userId,
    });
    return NextResponse.json({ data: result });
  } catch (error) {
    if (error instanceof VoiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return toErrorResponse(error);
  }
}
