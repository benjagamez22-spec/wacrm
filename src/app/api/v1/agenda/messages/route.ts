// ============================================================
// GET  /api/v1/agenda/messages  (scope: agenda:read)
// POST /api/v1/agenda/messages  (scope: agenda:write)
//
// Recados (messages taken by the voice agent, usually outside office
// hours). POST finds-or-creates the contact by phone and stores the
// note; GET lists them, optionally filtered by phone.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import {
  AgendaError,
  listAgendaMessages,
  recordAgendaMessage,
} from '@/lib/agenda/service';
import {
  agendaErrorResponse,
  optionalNumber,
  optionalString,
  readJsonObject,
  sourceFromBody,
} from '@/lib/agenda/http';

export async function GET(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'agenda:read');
    const url = new URL(request.url);
    const messages = await listAgendaMessages(ctx.supabase, ctx.accountId, {
      phone: optionalString(url.searchParams.get('phone'), 'phone'),
      limit: optionalNumber(url.searchParams.get('limit'), 'limit'),
    });
    return ok(messages);
  } catch (error) {
    return agendaErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'agenda:write');
    const body = await readJsonObject(request);
    const phone = optionalString(body.phone, 'phone');
    const text = optionalString(body.text, 'text');
    if (!phone) throw new AgendaError('bad_request', "Falta 'phone'.", 400);
    if (!text) throw new AgendaError('bad_request', "Falta 'text'.", 400);
    const message = await recordAgendaMessage(ctx.supabase, ctx.accountId, {
      phone,
      name: optionalString(body.name, 'name'),
      text,
      resourceId: optionalString(body.resource_id, 'resource_id'),
      source: sourceFromBody(body.source),
    });
    return ok(message, 201);
  } catch (error) {
    return agendaErrorResponse(error);
  }
}
