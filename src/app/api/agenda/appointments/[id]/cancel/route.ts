import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { AgendaError, cancelAppointment } from "@/lib/agenda/service";

/**
 * POST /api/agenda/appointments/:id/cancel
 * Staff-driven cancellation from the dashboard. The appointment stays
 * as history (status cancelled), frees the slot and mirrors the change
 * to Google Calendar when the account is connected.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("agent");
    const { id } = await params;
    const appointment = await cancelAppointment(
      ctx.supabase,
      ctx.accountId,
      id,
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
