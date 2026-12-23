// ============================================================
// Agenda · business rules that don't need a database.
//
// Offers (the slots the agent actually showed the caller) are the
// guard against the model inventing times: an appointment may only
// be booked for a slot that was offered by this account in the last
// 30 minutes. These helpers keep that rule and the availability
// window unit-testable.
// ============================================================

import {
  addDays,
  dateRange,
  formatLocalDateTime,
  isValidDateString,
} from './schedule';

export type AppointmentStatus =
  | 'scheduled'
  | 'rescheduled'
  | 'cancelled'
  | 'completed'
  | 'no_show';

export const ACTIVE_APPOINTMENT_STATUSES: readonly AppointmentStatus[] = [
  'scheduled',
  'rescheduled',
];

export const OFFER_TTL_MINUTES = 30;
export const MAX_AVAILABILITY_DAYS = 31;

export class AgendaInputError extends Error {
  readonly code = 'bad_request';
  constructor(message: string) {
    super(message);
    this.name = 'AgendaInputError';
  }
}

export interface AgendaOffer {
  offerId: string;
  accountId: string;
  resourceId: string;
  service: string;
  durationMin: number;
  startsAt: string;
  endsAt: string;
  expiresAt: string;
}

export type OfferCheck =
  | { ok: true }
  | {
      ok: false;
      code: 'not_offered' | 'offer_expired';
      message: string;
    };

export interface AvailabilityDateQuery {
  date?: string | null;
  from?: string | null;
  to?: string | null;
  timezone: string;
  now: Date;
}

/** Resolve the inclusive list of business-local dates to check. */
export function availabilityDates(input: AvailabilityDateQuery): string[] {
  const date = (input.date ?? '').trim();
  const from = (input.from ?? '').trim();
  const to = (input.to ?? '').trim();

  if (date && (from || to)) {
    throw new AgendaInputError('Usa date o from/to, no ambos.');
  }
  if (date) {
    if (!isValidDateString(date)) {
      throw new AgendaInputError('La fecha no es válida (usa YYYY-MM-DD).');
    }
    return [date];
  }

  const today = formatLocalDateTime(input.now, input.timezone).date;
  let start: string;
  let end: string;
  if (from && to) {
    start = from;
    end = to;
  } else if (from) {
    start = from;
    end = addDays(from, 6);
  } else if (to) {
    start = today;
    end = to;
  } else {
    start = today;
    end = addDays(today, 6);
  }

  if (!isValidDateString(start) || !isValidDateString(end)) {
    throw new AgendaInputError('La fecha no es válida (usa YYYY-MM-DD).');
  }
  if (start > end) {
    throw new AgendaInputError('El rango de fechas está invertido.');
  }
  const dates = dateRange(start, end);
  if (dates.length === 0) {
    throw new AgendaInputError('El rango de fechas no es válido.');
  }
  if (dates.length > MAX_AVAILABILITY_DAYS) {
    throw new AgendaInputError(
      `El rango no puede superar ${MAX_AVAILABILITY_DAYS} días.`
    );
  }
  return dates;
}

export function isActiveAppointmentStatus(status: string): boolean {
  return (ACTIVE_APPOINTMENT_STATUSES as readonly string[]).includes(status);
}

/**
 * A booking request is valid only when it names a slot that this
 * account offered, and that offer has not expired.
 */
export function validateOfferForBooking(
  offer: AgendaOffer | null | undefined,
  params: { accountId: string; offerId: string; startsAt: string; now: Date }
): OfferCheck {
  const notOffered: OfferCheck = {
    ok: false,
    code: 'not_offered',
    message:
      'Ese horario no se le ofreció a esta persona en los últimos 30 minutos.',
  };
  if (!offer) return notOffered;
  if (offer.offerId !== params.offerId) return notOffered;
  if (offer.accountId !== params.accountId) return notOffered;
  const offeredMs = Date.parse(offer.startsAt);
  const requestedMs = Date.parse(params.startsAt);
  if (!Number.isFinite(offeredMs) || offeredMs !== requestedMs) {
    return notOffered;
  }
  const expiresMs = Date.parse(offer.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= params.now.getTime()) {
    return {
      ok: false,
      code: 'offer_expired',
      message: 'La oferta de horario expiró; vuelve a consultar disponibilidad.',
    };
  }
  return { ok: true };
}
