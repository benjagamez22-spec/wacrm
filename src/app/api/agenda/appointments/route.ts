import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { AgendaError, bookManualAppointment } from "@/lib/agenda/service";

/**
 * POST /api/agenda/appointments
 * Creates an appointment from the dashboard for an existing contact.
 * Requires an account member with agent privileges or higher.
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

    const contactId = typeof raw.contactId === "string" ? raw.contactId.trim() : "";
    const resourceId =
      typeof raw.resourceId === "string" ? raw.resourceId.trim() : "";
    const serviceId = typeof raw.serviceId === "string" ? raw.serviceId.trim() : "";
    const startsAt = typeof raw.startsAt === "string" ? raw.startsAt.trim() : "";
    const notes = typeof raw.notes === "string" ? raw.notes : null;

    if (!contactId) {
      return NextResponse.json(
        { error: "Selecciona un contacto." },
        { status: 400 },
      );
    }
    if (!resourceId) {
      return NextResponse.json(
        { error: "Selecciona un consultorio o doctor." },
        { status: 400 },
      );
    }
    if (!serviceId) {
      return NextResponse.json(
        { error: "Selecciona un servicio." },
        { status: 400 },
      );
    }
    if (!startsAt) {
      return NextResponse.json(
        { error: "Falta la fecha y hora de la cita." },
        { status: 400 },
      );
    }

    const appointment = await bookManualAppointment(ctx.supabase, ctx.accountId, {
      contactId,
      resourceId,
      serviceId,
      startsAt,
      notes,
    });

    return NextResponse.json({ appointment }, { status: 201 });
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
