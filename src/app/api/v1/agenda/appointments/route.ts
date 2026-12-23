// ============================================================
// GET  /api/v1/agenda/appointments  (scope: agenda:read)
// POST /api/v1/agenda/appointments  (scope: agenda:write)
//
// GET lists appointments of the key's account, optionally filtered
// by phone, contact_id, status and a [from, to) start-time window.
// POST books a slot from a live offer (see /agenda/availability).
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import {
  AgendaError,
  bookFromOffer,
  listAppointments,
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
    const appointments = await listAppointments(ctx.supabase, ctx.accountId, {
      phone: optionalString(url.searchParams.get('phone'), 'phone'),
      contactId: optionalString(url.searchParams.get('contact_id'), 'contact_id'),
      status: optionalString(url.searchParams.get('status'), 'status'),
      from: optionalString(url.searchParams.get('from'), 'from'),
      to: optionalString(url.searchParams.get('to'), 'to'),
      limit: optionalNumber(url.searchParams.get('limit'), 'limit'),
      order: url.searchParams.get('order') === 'desc' ? 'desc' : 'asc',
    });
    return ok(appointments);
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
    const offerId = optionalString(args.offer_id, 'offer_id');
    const startsAt = optionalString(args.starts_at, 'starts_at');
    if (!phone) throw new AgendaError('bad_request', "Falta 'phone'.", 400);
    if (!offerId) throw new AgendaError('bad_request', "Falta 'offer_id'.", 400);
    if (!startsAt) throw new AgendaError('bad_request', "Falta 'starts_at'.", 400);
    const appointment = await bookFromOffer(ctx.supabase, ctx.accountId, {
      phone,
      name: optionalString(args.name, 'name'),
      offerId,
      startsAt,
      notes: optionalString(args.notes, 'notes'),
      source: sourceFromBody(args.source) ?? (fromRetell ? 'voice' : null),
    });
    await linkRetellCallToContact(
      ctx.supabase,
      ctx.accountId,
      ctx.keyId,
      call,
      phone,
      appointment.contact_id
    );
    return ok(appointment, 201);
  } catch (error) {
    return agendaErrorResponse(error);
  }
}
