// ============================================================
// POST /api/v1/agenda/appointments/cancel  (scope: agenda:write)
//
// Tool-friendly variant of POST /appointments/{id}/cancel: the
// appointment id travels in the body for Retell custom functions.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { AgendaError, cancelAppointment } from '@/lib/agenda/service';
import {
  agendaErrorResponse,
  callerPhoneFromCall,
  optionalString,
  readJsonObject,
  unwrapToolRequest,
} from '@/lib/agenda/http';
import { linkRetellCallToContact } from '@/lib/voice/call-link';

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'agenda:write');
    const raw = await readJsonObject(request);
    const { args, call } = unwrapToolRequest(raw);
    const appointmentId = optionalString(args.appointment_id, 'appointment_id');
    if (!appointmentId) {
      throw new AgendaError('bad_request', "Falta 'appointment_id'.", 400);
    }
    const appointment = await cancelAppointment(
      ctx.supabase,
      ctx.accountId,
      appointmentId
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
