import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { AgendaError, getManualAvailability } from "@/lib/agenda/service";

/**
 * POST /api/agenda/availability
 * Manual availability for an existing contact's appointment dialog, or for a
 * reschedule (passing appointmentId to inherit resource, service and duration).
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole("agent");
    const raw = (await request.json().catch(() => null)) as
      | Record<string, unknown>
      | null;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return NextResponse.json(
        { error: "El cuerpo de la solicitud no es válido." },
        { status: 400 },
      );
    }

    const date = typeof raw.date === "string" ? raw.date.trim() : "";
    const appointmentId =
      typeof raw.appointmentId === "string" ? raw.appointmentId.trim() : null;
    const resourceId =
      typeof raw.resourceId === "string" ? raw.resourceId.trim() : null;
    const serviceId =
      typeof raw.serviceId === "string" ? raw.serviceId.trim() : null;

    if (!date) {
      return NextResponse.json(
        { error: "Falta la fecha." },
        { status: 400 },
      );
    }

    const availability = await getManualAvailability(ctx.supabase, ctx.accountId, {
      date,
      appointmentId,
      resourceId,
      serviceId,
    });
    return NextResponse.json({ availability });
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
