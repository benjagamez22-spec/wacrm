import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { AgendaError, ensureAgendaDefaults } from "@/lib/agenda/service";
import { supabaseAdmin } from "@/lib/agenda/admin-client";

/**
 * POST /api/agenda/bootstrap
 * Ensures the account has at least one active office and service before the
 * manual appointment dialog opens. Uses a service-role client scoped to the
 * authenticated account so an agent can also work on a fresh account.
 */
export async function POST() {
  try {
    const ctx = await requireRole("agent");
    const config = await ensureAgendaDefaults(supabaseAdmin(), ctx.accountId);
    return NextResponse.json({
      resources: config.resources.map((resource) => ({
        id: resource.id,
        name: resource.name,
        timezone: resource.timezone,
      })),
      services: config.services.map((service) => ({
        id: service.id,
        name: service.name,
        duration_min: service.duration_min,
      })),
    });
  } catch (error) {
    if (error instanceof AgendaError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    return toErrorResponse(error);
  }
}
