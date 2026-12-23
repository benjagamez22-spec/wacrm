// ============================================================
// GET /api/v1/agenda/resources  (scope: agenda:read)
//
// Lists active resources (consultorio / doctor) and services so an
// agent can ask which one the caller wants. Read-only: configuration
// happens from the dashboard.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { validateWorkHours } from '@/lib/agenda/schedule';
import { ensureAgendaDefaults } from '@/lib/agenda/service';
import { agendaErrorResponse } from '@/lib/agenda/http';

export async function GET(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'agenda:read');
    const config = await ensureAgendaDefaults(ctx.supabase, ctx.accountId);
    return ok({
      resources: config.resources.map((r) => ({
        id: r.id,
        name: r.name,
        timezone: r.timezone,
        work_hours: validateWorkHours(r.work_hours),
        slot_step_min: r.slot_step_min,
        min_notice_min: r.min_notice_min,
      })),
      services: config.services.map((s) => ({
        id: s.id,
        name: s.name,
        duration_min: s.duration_min,
      })),
    });
  } catch (error) {
    return agendaErrorResponse(error);
  }
}
