// ============================================================
// POST /api/voice/agent/web-call  (session, admin+)
//
// Creates a server-side v3 web call for the account's published agent
// and returns the short-lived connection details for the browser SDK.
// The API key stays on the server; only the call token reaches the UI.
// ============================================================

import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { getVoiceAgent } from "@/lib/voice/agent-setup";
import { RetellError, createRetellWebCall } from "@/lib/voice/retell";
import { decryptVoiceAgentApiKey } from "@/lib/voice/webhook";

export async function POST() {
  try {
    const ctx = await requireRole("admin");

    const limit = checkRateLimit(
      `voice:web-call:${ctx.userId}`,
      RATE_LIMITS.voiceTestCall,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const db = supabaseAdmin();
    const agent = await getVoiceAgent(db, ctx.accountId);
    if (!agent || !agent.agent_id || !agent.is_active) {
      return NextResponse.json(
        { error: "El agente de voz no está activo." },
        { status: 409 },
      );
    }

    const apiKey = decryptVoiceAgentApiKey(agent);
    const call = await createRetellWebCall(apiKey, {
      agent_id: agent.agent_id,
      agent_version: "latest_published",
      metadata: { source: "crm_voice_test" },
    });

    if (!call.call_id || !call.access_token) {
      console.error("[voice/web-call] incomplete web call response");
      return NextResponse.json(
        { error: "No se pudo iniciar la llamada de prueba." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      data: {
        callId: call.call_id,
        accessToken: call.access_token,
        transport: call.transport ?? "gateway",
        iceServers: call.ice_servers ?? [],
        expiresAt: call.expires_at ?? null,
      },
    });
  } catch (error) {
    if (error instanceof RetellError) {
      console.error("[voice/web-call] voice service error:", error.status);
      return NextResponse.json(
        { error: "No se pudo iniciar la llamada de prueba." },
        { status: 502 },
      );
    }
    return toErrorResponse(error);
  }
}
