// ============================================================
// Retell API client + webhook signature verification.
//
// The voice agent lives in Retell (D-016). wacrm creates/updates it
// through the public API and verifies every inbound webhook with the
// account's Retell API key.
// ============================================================

import { createHmac, timingSafeEqual } from 'node:crypto';
import { sanitizeCustomerText } from '@/lib/brand/sanitize';

const DEFAULT_BASE_URL = 'https://api.retellai.com';

export class RetellError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = 'RetellError';
    this.status = status;
    this.body = body;
  }
}

function baseUrl(): string {
  return (process.env.RETELL_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '');
}

function errorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    const candidate = record.message ?? record.error;
    if (typeof candidate === 'string' && candidate.trim()) return sanitizeCustomerText(candidate);
  }
  if (typeof body === 'string' && body.trim()) return body.slice(0, 300);
  return fallback;
}

async function retellRequest<T>(
  apiKey: string,
  method: string,
  path: string,
  body?: unknown,
  query?: Record<string, string | number>
): Promise<T> {
  const url = new URL(baseUrl() + path);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  }
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new RetellError(
      `No se pudo contactar con el servicio de voz: ${sanitizeCustomerText(error instanceof Error ? error.message : String(error))}`,
      0
    );
  }
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  if (!res.ok) {
    throw new RetellError(
      errorMessage(parsed, `El servicio de voz respondió ${res.status}`),
      res.status,
      parsed
    );
  }
  return (parsed ?? {}) as T;
}

// ------------------------------------------------------------
// Webhook signature (official algorithm, see docs "Verify Without SDK")
// ------------------------------------------------------------

/**
 * Verify `X-Retell-Signature: v=<unix_ms>,d=<hex>`.
 *
 * The digest is HMAC-SHA256(apiKey, rawBody + timestampString) and
 * the timestamp must be within ±5 minutes of now.
 */
export function verifyRetellSignature(
  rawBody: string,
  signature: string | null | undefined,
  apiKey: string,
  nowMs: number = Date.now()
): boolean {
  if (!signature || !apiKey) return false;
  const match = /^v=(\d+),d=([0-9a-f]+)$/i.exec(signature.trim());
  if (!match) return false;
  const timestamp = match[1];
  const received = match[2].toLowerCase();
  if (Math.abs(nowMs - Number(timestamp)) > 5 * 60 * 1000) return false;
  const expected = createHmac('sha256', apiKey)
    .update(rawBody + timestamp)
    .digest('hex');
  if (expected.length !== received.length) return false;
  try {
    return timingSafeEqual(
      Buffer.from(expected, 'hex'),
      Buffer.from(received, 'hex')
    );
  } catch {
    return false;
  }
}

// ------------------------------------------------------------
// Types (only the fields we use)
// ------------------------------------------------------------

export interface RetellLlmResponse {
  llm_id: string;
  version: number;
  is_published?: boolean;
  [key: string]: unknown;
}

export interface RetellAgentResponse {
  agent_id: string;
  version: number;
  is_published?: boolean;
  agent_name?: string;
  response_engine?: { type?: string; llm_id?: string; version?: number };
  [key: string]: unknown;
}

export interface RetellAgentVersion {
  version: number;
  is_published?: boolean;
  base_version?: number | null;
  [key: string]: unknown;
}

export interface RetellLlmPayload {
  general_prompt?: string;
  general_tools?: unknown[];
  begin_message?: string | null;
  start_speaker?: 'agent' | 'user';
  model_config?: unknown;
  [key: string]: unknown;
}

export interface RetellAgentPayload {
  agent_name?: string;
  response_engine?: { type: 'retell-llm'; llm_id: string };
  voice_id?: string;
  voice_speed?: number;
  language?: string;
  timezone?: string;
  webhook_url?: string;
  webhook_events?: string[];
  opt_in_signed_url?: boolean;
  end_call_after_silence_ms?: number;
  max_call_duration_ms?: number;
  post_call_analysis_data?: unknown[];
  post_call_analysis_model?: string;
  [key: string]: unknown;
}

// ------------------------------------------------------------
// LLM / agent endpoints
// ------------------------------------------------------------

export async function createRetellLlm(
  apiKey: string,
  payload: RetellLlmPayload
): Promise<RetellLlmResponse> {
  return retellRequest<RetellLlmResponse>(apiKey, 'POST', '/create-retell-llm', payload);
}

export async function updateRetellLlm(
  apiKey: string,
  llmId: string,
  version: number,
  payload: RetellLlmPayload
): Promise<RetellLlmResponse> {
  return retellRequest<RetellLlmResponse>(
    apiKey,
    'PATCH',
    `/update-retell-llm/${encodeURIComponent(llmId)}`,
    payload,
    { version }
  );
}

export async function createRetellAgent(
  apiKey: string,
  payload: RetellAgentPayload
): Promise<RetellAgentResponse> {
  return retellRequest<RetellAgentResponse>(apiKey, 'POST', '/create-agent', payload);
}

export async function getRetellAgent(
  apiKey: string,
  agentId: string,
  version?: number | 'latest_published'
): Promise<RetellAgentResponse> {
  return retellRequest<RetellAgentResponse>(
    apiKey,
    'GET',
    `/get-agent/${encodeURIComponent(agentId)}`,
    undefined,
    version !== undefined ? { version } : undefined
  );
}

export async function listRetellAgentVersions(
  apiKey: string,
  agentId: string
): Promise<{ items?: RetellAgentVersion[]; has_more?: boolean; pagination_key?: string }> {
  return retellRequest(
    apiKey,
    'GET',
    `/list-agent-versions/${encodeURIComponent(agentId)}`,
    undefined,
    { limit: 1000 }
  );
}

export async function createRetellAgentVersion(
  apiKey: string,
  agentId: string,
  baseVersion: number
): Promise<RetellAgentResponse> {
  return retellRequest<RetellAgentResponse>(
    apiKey,
    'POST',
    `/create-agent-version/${encodeURIComponent(agentId)}`,
    { base_version: baseVersion }
  );
}

export async function updateRetellAgent(
  apiKey: string,
  agentId: string,
  version: number,
  payload: RetellAgentPayload
): Promise<RetellAgentResponse> {
  return retellRequest<RetellAgentResponse>(
    apiKey,
    'PATCH',
    `/update-agent/${encodeURIComponent(agentId)}`,
    payload,
    { version }
  );
}

export async function publishRetellAgentVersion(
  apiKey: string,
  agentId: string,
  version: number
): Promise<unknown> {
  return retellRequest(
    apiKey,
    'POST',
    `/publish-agent-version/${encodeURIComponent(agentId)}`,
    { version }
  );
}

export interface RetellWebCallResponse {
  call_id: string;
  access_token: string;
  transport?: 'gateway' | 'livekit';
  ice_servers?: RTCIceServer[];
  expires_at?: number;
  [key: string]: unknown;
}

export interface RetellWebCallPayload {
  agent_id: string;
  agent_version?: number | 'latest_published';
  retell_llm_dynamic_variables?: Record<string, string>;
  metadata?: Record<string, unknown>;
}

/**
 * Server-created v3 web call. The browser joins it with the returned
 * call id + access token (see RetellWebClient in the SDK).
 */
export async function createRetellWebCall(
  apiKey: string,
  payload: RetellWebCallPayload
): Promise<RetellWebCallResponse> {
  return retellRequest<RetellWebCallResponse>(apiKey, 'POST', '/v3/create-web-call', payload);
}
