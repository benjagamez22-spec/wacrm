// ============================================================
// PATCH /api/v1/agenda/appointments/{id}  (scope: agenda:write)
//
// Reschedules: the old appointment becomes `cancelled` and a new one
// `rescheduled` is created in a single transaction. The new start
// must belong to a live offer for the same resource and service.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { AgendaError, rescheduleFromOffer } from '@/lib/agenda/service';
import {
  agendaErrorResponse,
  optionalString,
  readJsonObject,
  sourceFromBody,
} from '@/lib/agenda/http';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireApiKey(request, 'agenda:write');
    const { id } = await params;
    const body = await readJsonObject(request);
    const offerId = optionalString(body.offer_id, 'offer_id');
    const startsAt = optionalString(body.starts_at, 'starts_at');
    if (!offerId) throw new AgendaError('bad_request', "Falta 'offer_id'.", 400);
    if (!startsAt) throw new AgendaError('bad_request', "Falta 'starts_at'.", 400);
    const appointment = await rescheduleFromOffer(ctx.supabase, ctx.accountId, id, {
      offerId,
      startsAt,
      source: sourceFromBody(body.source),
    });
    return ok(appointment);
  } catch (error) {
    return agendaErrorResponse(error);
  }
}
