// ============================================================
// POST /api/voice/retell/provision  (session, admin+)
//
// Crea o actualiza el agente de Retell de la cuenta y guarda su llave
// cifrada. La llamada real la dispara un administrador desde el panel
// (o desde un script autenticado); el agente no se crea al vuelo.
// El estado sin secretos se lee en GET /api/voice/retell.
// ============================================================

import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { VoiceError, provisionVoiceAgent } from '@/lib/voice/agent-setup';

function asString(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new VoiceError('bad_request', 'Los campos de texto deben ser cadenas.', 400);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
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
