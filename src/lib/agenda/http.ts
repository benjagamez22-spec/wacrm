// Helpers shared by the public agenda endpoints (v1 envelope).

import type { NextResponse } from 'next/server';
import { fail, toApiErrorResponse } from '@/lib/api/v1/respond';
import { isValidE164 } from '@/lib/whatsapp/phone-utils';

import { AgendaInputError } from './rules';
import { AgendaError, type AgendaSource } from './service';

export function agendaErrorResponse(error: unknown): NextResponse {
  if (error instanceof AgendaError) {
    return fail(error.code, error.message, error.status);
  }
  if (error instanceof AgendaInputError) {
    return fail('bad_request', error.message, 400);
  }
  return toApiErrorResponse(error);
}

export async function readJsonObject(
  request: Request
): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new AgendaError('bad_request', 'El cuerpo debe ser JSON válido.', 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AgendaError('bad_request', 'El cuerpo debe ser un objeto JSON.', 400);
  }
  return body as Record<string, unknown>;
}

export function optionalString(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new AgendaError('bad_request', `${field} debe ser texto.`, 400);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function optionalNumber(value: unknown, field: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    throw new AgendaError('bad_request', `${field} debe ser un número.`, 400);
  }
  return n;
}

export function sourceFromBody(value: unknown): AgendaSource | null {
  return value === 'agent' || value === 'operator' || value === 'voice'
    ? value
    : null;
}

// ------------------------------------------------------------
// Retell custom-function payloads
//
// By default Retell wraps tool arguments as { name, call, args }.
// The call object lets us read the real caller number (from_number)
// instead of trusting the model to copy it. A plain API client still
// sends the flat body the rest of the public API documents.
// ------------------------------------------------------------

export interface RetellCallContext {
  call_id?: string;
  agent_id?: string;
  from_number?: string;
  to_number?: string;
  metadata?: Record<string, unknown>;
  retell_llm_dynamic_variables?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface UnwrappedToolRequest {
  args: Record<string, unknown>;
  call: RetellCallContext | null;
  fromRetell: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function unwrapToolRequest(body: Record<string, unknown>): UnwrappedToolRequest {
  if (
    isRecord(body.args) &&
    isRecord(body.call) &&
    typeof body.name === 'string'
  ) {
    return {
      args: body.args,
      call: body.call as RetellCallContext,
      fromRetell: true,
    };
  }
  return { args: body, call: null, fromRetell: false };
}

function validPhone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && isValidE164(trimmed) ? trimmed : null;
}

/** Caller phone from a Retell call object, or null. */
export function callerPhoneFromCall(
  call: RetellCallContext | null | undefined
): string | null {
  if (!call || !isRecord(call)) return null;
  const dynamic = isRecord(call.retell_llm_dynamic_variables)
    ? call.retell_llm_dynamic_variables
    : null;
  const metadata = isRecord(call.metadata) ? call.metadata : null;
  for (const candidate of [
    call.from_number,
    dynamic?.user_number,
    metadata?.phone,
  ]) {
    const phone = validPhone(candidate);
    if (phone) return phone;
  }
  return null;
}
