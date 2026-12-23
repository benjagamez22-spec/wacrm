// ============================================================
// POST /api/v1/agenda/availability  (scope: agenda:read)
//
// Computes free slots for a resource/service/date window and stores
// them as a short-lived offer. The booking and reschedule endpoints
// only accept a slot from a live offer, so the model cannot invent a
// time that was never shown to the caller.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { computeAvailability, createOffer } from '@/lib/agenda/service';
import {
  agendaErrorResponse,
  optionalNumber,
  optionalString,
  readJsonObject,
  unwrapToolRequest,
} from '@/lib/agenda/http';

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'agenda:read');
    const raw = await readJsonObject(request);
    const { args } = unwrapToolRequest(raw);
    const result = await computeAvailability(ctx.supabase, ctx.accountId, {
      date: optionalString(args.date, 'date'),
      from: optionalString(args.from, 'from'),
      to: optionalString(args.to, 'to'),
      resourceId: optionalString(args.resource_id, 'resource_id'),
      resource: optionalString(args.resource, 'resource'),
      service: optionalString(args.service, 'service'),
      preferredTime: optionalString(args.preferred_time, 'preferred_time'),
      limit: optionalNumber(args.limit, 'limit'),
    });
    const offer = await createOffer(ctx.supabase, ctx.accountId, result);
    return ok({
      resource: {
        id: result.resource.id,
        name: result.resource.name,
        timezone: result.resource.timezone,
      },
      service: result.serviceName,
      duration_min: result.durationMin,
      timezone: result.timezone,
      dates: result.dates,
      offer_id: offer?.offerId ?? null,
      offer_expires_at: offer?.expiresAt ?? null,
      total_free: result.totalFree,
      limit: result.limit,
      slots: result.slots.map((s) => ({
        starts_at: s.startsAt,
        ends_at: s.endsAt,
        date: s.localDate,
        time: s.localTime,
        weekday: s.weekday,
      })),
    });
  } catch (error) {
    return agendaErrorResponse(error);
  }
}
