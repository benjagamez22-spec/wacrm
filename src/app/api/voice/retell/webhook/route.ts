// ============================================================
// POST /api/voice/retell/webhook
//
// Retell call lifecycle events (call_started / call_ended /
// call_analyzed). The signature is verified with the account's Retell
// API key before anything is written. Returns 2xx quickly; Retell
// retries non-2xx up to 3 times.
// ============================================================

import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { verifyRetellSignature } from '@/lib/voice/retell';
import {
  decryptVoiceAgentApiKey,
  getVoiceAgentByAgentId,
  processRetellWebhook,
  type RetellWebhookPayload,
} from '@/lib/voice/webhook';

export async function POST(request: Request) {
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  let payload: RetellWebhookPayload;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return new NextResponse(null, { status: 400 });
    }
    payload = parsed as RetellWebhookPayload;
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  const call = payload.call;
  const agentId =
    call && typeof call.agent_id === 'string' ? call.agent_id : null;
  if (!agentId) return new NextResponse(null, { status: 400 });

  const db = supabaseAdmin();
  let agent;
  try {
    agent = await getVoiceAgentByAgentId(db, agentId);
  } catch (error) {
    console.error('[voice/webhook] no se pudo leer voice_agents:', error);
    return new NextResponse(null, { status: 500 });
  }
  if (!agent) {
    console.warn('[voice/webhook] agente desconocido:', agentId);
    return new NextResponse(null, { status: 401 });
  }

  let apiKey: string;
  try {
    apiKey = decryptVoiceAgentApiKey(agent);
  } catch (error) {
    console.error('[voice/webhook] la llave de Retell no se pudo descifrar:', error);
    return new NextResponse(null, { status: 500 });
  }

  const signature = request.headers.get('x-retell-signature');
  if (!verifyRetellSignature(raw, signature, apiKey)) {
    console.warn(
      `[voice/webhook] firma inválida (header ${signature ? 'presente' : 'ausente'}) para agente ${agentId}`
    );
    return new NextResponse(null, { status: 401 });
  }

  try {
    const result = await processRetellWebhook(db, agent, payload);
    if (result.processed) {
      console.log(
        `[voice/webhook] ${result.event} ${result.callId} -> contact ${result.contactId}, conversation ${result.conversationId}`
      );
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('[voice/webhook] procesamiento falló:', error);
    // 500 makes Retell retry; the handler is idempotent.
    return new NextResponse(null, { status: 500 });
  }
}
