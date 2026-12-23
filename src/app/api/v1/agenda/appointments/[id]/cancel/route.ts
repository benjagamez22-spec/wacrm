// ============================================================
// POST /api/v1/agenda/appointments/{id}/cancel  (scope: agenda:write)
//
// Cancels an active appointment. The row stays as history and the
// slot is freed; calling it again returns 409 not_active.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { cancelAppointment } from '@/lib/agenda/service';
import { agendaErrorResponse } from '@/lib/agenda/http';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireApiKey(request, 'agenda:write');
    const { id } = await params;
    const appointment = await cancelAppointment(ctx.supabase, ctx.accountId, id);
    return ok(appointment);
  } catch (error) {
    return agendaErrorResponse(error);
  }
}
