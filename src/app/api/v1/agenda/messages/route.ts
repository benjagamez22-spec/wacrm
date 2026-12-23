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
  callerPhoneFromCall,
  optionalNumber,
  optionalString,
  readJsonObject,
  sourceFromBody,
  unwrapToolRequest,
} from '@/lib/agenda/http';
import { linkRetellCallToContact } from '@/lib/voice/call-link';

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
    const raw = await readJsonObject(request);
    const { args, call, fromRetell } = unwrapToolRequest(raw);
    const phone = callerPhoneFromCall(call) ?? optionalString(args.phone, 'phone');
    const text = optionalString(args.text, 'text');
    if (!phone) throw new AgendaError('bad_request', "Falta 'phone'.", 400);
    if (!text) throw new AgendaError('bad_request', "Falta 'text'.", 400);
    const message = await recordAgendaMessage(ctx.supabase, ctx.accountId, {
      phone,
      name: optionalString(args.name, 'name'),
      text,
      resourceId: optionalString(args.resource_id, 'resource_id'),
      source: sourceFromBody(args.source) ?? (fromRetell ? 'voice' : null),
    });
    await linkRetellCallToContact(
      ctx.supabase,
      ctx.accountId,
      ctx.keyId,
      call,
      phone,
      message.contact_id
    );
    return ok(message, 201);
  } catch (error) {
    return agendaErrorResponse(error);
  }
}
