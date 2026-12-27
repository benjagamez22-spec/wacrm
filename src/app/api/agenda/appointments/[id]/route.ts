import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import {
  AgendaError,
  rescheduleManualAppointment,
} from "@/lib/agenda/service";

/**
 * PATCH /api/agenda/appointments/:id
 * Staff-driven reschedule: the appointment keeps its contact, resource,
 * service and duration; the URL and body are validated server-side.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("agent");
    const { id } = await params;
    const raw = (await request.json().catch(() => null)) as
      | Record<string, unknown>
      | null;
    const startsAt = typeof raw?.startsAt === "string" ? raw.startsAt.trim() : "";
    if (!startsAt) {
      return NextResponse.json(
        { error: "Falta la fecha y hora de la cita." },
        { status: 400 },
      );
    }

    const appointment = await rescheduleManualAppointment(
      ctx.supabase,
      ctx.accountId,
      id,
      { startsAt },
    );
    return NextResponse.json({ appointment });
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
