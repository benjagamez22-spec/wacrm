// ============================================================
// POST /api/v1/agenda/appointments/reschedule  (scope: agenda:write)
//
// Tool-friendly variant of PATCH /appointments/{id}: Retell custom
// functions cannot put an LLM-supplied appointment id in the URL, so
// the id comes in the body. The same service validates the offer and
// reschedules atomically.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { AgendaError, rescheduleFromOffer } from '@/lib/agenda/service';
import {
  agendaErrorResponse,
  callerPhoneFromCall,
  optionalString,
  readJsonObject,
  sourceFromBody,
  unwrapToolRequest,
} from '@/lib/agenda/http';
import { linkRetellCallToContact } from '@/lib/voice/call-link';

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'agenda:write');
    const raw = await readJsonObject(request);
    const { args, call, fromRetell } = unwrapToolRequest(raw);
    const appointmentId = optionalString(args.appointment_id, 'appointment_id');
    const offerId = optionalString(args.offer_id, 'offer_id');
    const startsAt = optionalString(args.starts_at, 'starts_at');
    if (!appointmentId) {
      throw new AgendaError('bad_request', "Falta 'appointment_id'.", 400);
    }
    if (!offerId) throw new AgendaError('bad_request', "Falta 'offer_id'.", 400);
    if (!startsAt) throw new AgendaError('bad_request', "Falta 'starts_at'.", 400);
    const appointment = await rescheduleFromOffer(
      ctx.supabase,
      ctx.accountId,
      appointmentId,
      {
        offerId,
        startsAt,
        source: sourceFromBody(args.source) ?? (fromRetell ? 'voice' : null),
      }
    );
    await linkRetellCallToContact(
      ctx.supabase,
      ctx.accountId,
      ctx.keyId,
      call,
      appointment.contact?.phone ?? callerPhoneFromCall(call),
      appointment.contact_id
    );
    return ok(appointment);
  } catch (error) {
    return agendaErrorResponse(error);
  }
}
