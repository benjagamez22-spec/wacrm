// ============================================================
// POST /api/v1/agenda/appointments/lookup  (scope: agenda:read)
//
// Tool-friendly lookup: "which upcoming active appointments does
// this caller have?". The phone comes from the Retell call object
// (or from args.phone for a web call where it had to be asked).
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { AgendaError, listAppointments } from '@/lib/agenda/service';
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
    const ctx = await requireApiKey(request, 'agenda:read');
    const raw = await readJsonObject(request);
    const { args, call } = unwrapToolRequest(raw);
    const phone = callerPhoneFromCall(call) ?? optionalString(args.phone, 'phone');
    if (!phone) throw new AgendaError('bad_request', "Falta 'phone'.", 400);
    const appointments = await listAppointments(ctx.supabase, ctx.accountId, {
      phone,
      from: new Date().toISOString(),
      activeOnly: true,
      order: 'asc',
      limit: 5,
    });
    const first = appointments[0];
    await linkRetellCallToContact(
      ctx.supabase,
      ctx.accountId,
      ctx.keyId,
      call,
      first?.contact?.phone ?? phone,
      first?.contact_id ?? null
    );
    return ok(appointments);
  } catch (error) {
    return agendaErrorResponse(error);
  }
}
