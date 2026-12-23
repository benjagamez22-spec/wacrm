// Helpers shared by the public agenda endpoints (v1 envelope).

import type { NextResponse } from 'next/server';
import { fail, toApiErrorResponse } from '@/lib/api/v1/respond';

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
