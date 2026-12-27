// ============================================================
// Agenda · database-backed operations.
//
// Every query is scoped by account_id. These functions are called
// from the public API (service-role client, authenticated by an API
// key) and can also be called from the dashboard with the SSR client,
// where the RLS policies of migration 041 apply as a second layer.
// ============================================================

import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

import { ContactError, findOrCreateContact, resolveAuditUserId } from '@/lib/api/v1/contacts';
import { findExistingContact } from '@/lib/contacts/dedupe';
import { isValidE164, sanitizePhoneForMeta } from '@/lib/whatsapp/phone-utils';

import {
  DEFAULT_SERVICE_NAME,
  DEFAULT_TIMEZONE,
  DEFAULT_WORK_HOURS,
  addDays,
  formatLocalDateTime,
  hmToMinutes,
  isValidDateString,
  localDateTimeToUtc,
  resolveService,
  selectOfferSlots,
  slotsForDay,
  validateWorkHours,
  type AgendaService,
  type BusyInterval,
  type Slot,
  type WorkRange,
} from './schedule';
import {
  ACTIVE_APPOINTMENT_STATUSES,
  AgendaInputError,
  OFFER_TTL_MINUTES,
  availabilityDates,
  isActiveAppointmentStatus,
  validateOfferForBooking,
  type AgendaOffer,
  type AppointmentStatus,
} from './rules';
import { syncAppointmentToGoogle } from './google-sync';

export type AgendaSource = 'agent' | 'operator' | 'voice';

export interface AgendaResourceRow {
  id: string;
  account_id: string;
  name: string;
  timezone: string;
  work_hours: WorkRange[];
  slot_step_min: number;
  min_notice_min: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface AgendaServiceRow {
  id: string;
  account_id: string;
  name: string;
  duration_min: number;
  is_active: boolean;
}

export interface AppointmentRow {
  id: string;
  account_id: string;
  resource_id: string;
  contact_id: string;
  conversation_id: string | null;
  service: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  notes: string | null;
  created_by: AgendaSource;
  google_event_id: string | null;
  google_sync_pending: boolean;
  created_at: string;
  updated_at: string;
}

export interface AgendaOfferRow {
  offer_id: string;
  account_id: string;
  resource_id: string;
  service: string;
  duration_min: number;
  starts_at: string;
  ends_at: string;
  expires_at: string;
  created_at?: string;
}

export interface AgendaMessageRow {
  id: string;
  account_id: string;
  contact_id: string;
  resource_id: string | null;
  text: string;
  created_by: AgendaSource;
  read_at: string | null;
  created_at: string;
}

export interface ContactSummary {
  id: string;
  name: string | null;
  phone: string;
}

export interface ResourceSummary {
  id: string;
  name: string;
  timezone: string;
}

export interface AppointmentView {
  id: string;
  account_id: string;
  resource_id: string;
  contact_id: string;
  conversation_id: string | null;
  service: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  notes: string | null;
  created_by: AgendaSource;
  google_event_id: string | null;
  google_sync_pending: boolean;
  starts_at_local: { date: string; time: string; timezone: string };
  ends_at_local: { date: string; time: string; timezone: string };
  contact: ContactSummary | null;
  resource: ResourceSummary | null;
  created_at: string;
  updated_at: string;
}

export interface AgendaMessageView extends AgendaMessageRow {
  contact: ContactSummary | null;
}

export const DEFAULT_RESOURCE_NAME = 'Consultorio';
export const DEFAULT_SLOT_STEP_MIN = 30;
export const DEFAULT_MIN_NOTICE_MIN = 60;
export const DEFAULT_OFFER_LIMIT = 8;
export const MAX_OFFER_LIMIT = 50;

const MAX_NOTES = 1000;
const MAX_MESSAGE = 2000;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class AgendaError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'AgendaError';
    this.code = code;
    this.status = status;
  }
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

function internal(message: string, error: unknown): AgendaError {
  console.error(`[agenda] ${message}:`, error);
  return new AgendaError('internal', 'No se pudo completar la operación de agenda.', 500);
}

function badRequest(message: string): AgendaError {
  return new AgendaError('bad_request', message, 400);
}

function normalizeSource(value: unknown, fallback: AgendaSource = 'agent'): AgendaSource {
  return value === 'operator' || value === 'voice' || value === 'agent' ? value : fallback;
}

function requirePhone(phone: unknown): string {
  const raw = typeof phone === 'string' ? phone.trim() : '';
  const digits = sanitizePhoneForMeta(raw);
  if (!raw || !isValidE164(digits)) {
    throw badRequest(
      "'phone' debe ser un número válido en formato E.164 (por ejemplo +525512345678)."
    );
  }
  return digits;
}

function isOverlapError(error: unknown): boolean {
  const e = error as { code?: string; message?: string; details?: string } | null;
  const text = `${e?.message ?? ''} ${e?.details ?? ''}`;
  return (
    e?.code === '23P01' ||
    /ex_appointments_no_overlap|conflicting key value|overlaps?/i.test(text)
  );
}

function isContactError(error: unknown): error is ContactError {
  return (
    error instanceof ContactError ||
    (error instanceof Error &&
      error.name === 'ContactError' &&
      typeof (error as { status?: unknown }).status === 'number')
  );
}

function mapContactError(error: unknown): never {
  if (isContactError(error)) {
    throw new AgendaError(
      error.status === 400 ? 'bad_request' : 'internal',
      error.message,
      error.status === 400 ? 400 : 500
    );
  }
  throw error;
}

async function ensureContact(
  db: SupabaseClient,
  accountId: string,
  phone: string,
  name?: string | null
): Promise<string> {
  try {
    const auditUserId = await resolveAuditUserId(db, accountId);
    const contact = await findOrCreateContact(db, accountId, auditUserId, {
      phone,
      name: name?.trim() || null,
    });
    return contact.id;
  } catch (error) {
    if (isContactError(error)) mapContactError(error);
    throw internal('no se pudo resolver el contacto', error);
  }
}

async function getContactSummary(
  db: SupabaseClient,
  contactId: string | null | undefined
): Promise<ContactSummary | null> {
  if (!contactId) return null;
  const { data, error } = await db
    .from('contacts')
    .select('id, name, phone')
    .eq('id', contactId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as { id: string; name: string | null; phone: string | null };
  return { id: row.id, name: row.name ?? null, phone: row.phone ?? '' };
}

async function getResourceRow(
  db: SupabaseClient,
  accountId: string,
  resourceId: string
): Promise<AgendaResourceRow | null> {
  if (!isUuid(resourceId)) return null;
  const { data, error } = await db
    .from('agenda_resources')
    .select('*')
    .eq('account_id', accountId)
    .eq('id', resourceId)
    .maybeSingle();
  if (error) throw internal('no se pudo leer el consultorio', error);
  return (data as AgendaResourceRow | null) ?? null;
}

async function getResourceSummary(
  db: SupabaseClient,
  accountId: string,
  resourceId: string
): Promise<ResourceSummary | null> {
  const row = await getResourceRow(db, accountId, resourceId);
  return row ? { id: row.id, name: row.name, timezone: row.timezone } : null;
}

export function serializeAppointment(
  row: AppointmentRow,
  resource?: { id: string; name: string; timezone: string } | null,
  contact?: ContactSummary | null
): AppointmentView {
  const timezone = resource?.timezone ?? DEFAULT_TIMEZONE;
  const start = formatLocalDateTime(new Date(row.starts_at), timezone);
  const end = formatLocalDateTime(new Date(row.ends_at), timezone);
  return {
    id: row.id,
    account_id: row.account_id,
    resource_id: row.resource_id,
    contact_id: row.contact_id,
    conversation_id: row.conversation_id,
    service: row.service,
    starts_at: new Date(row.starts_at).toISOString(),
    ends_at: new Date(row.ends_at).toISOString(),
    status: row.status,
    notes: row.notes,
    created_by: row.created_by,
    google_event_id: row.google_event_id,
    google_sync_pending: row.google_sync_pending,
    starts_at_local: { ...start, timezone },
    ends_at_local: { ...end, timezone },
    contact: contact ?? null,
    resource: resource
      ? { id: resource.id, name: resource.name, timezone: resource.timezone }
      : null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// ------------------------------------------------------------
// Config (defaults per account)
// ------------------------------------------------------------

export async function ensureAgendaDefaults(
  db: SupabaseClient,
  accountId: string
): Promise<{ resources: AgendaResourceRow[]; services: AgendaServiceRow[] }> {
  let resources = await db
    .from('agenda_resources')
    .select('*')
    .eq('account_id', accountId)
    .order('created_at', { ascending: true });
  if (resources.error) throw internal('no se pudieron leer los consultorios', resources.error);

  if ((resources.data ?? []).length === 0) {
    const inserted = await db.from('agenda_resources').upsert(
      {
        account_id: accountId,
        name: DEFAULT_RESOURCE_NAME,
        timezone: DEFAULT_TIMEZONE,
        work_hours: DEFAULT_WORK_HOURS,
        slot_step_min: DEFAULT_SLOT_STEP_MIN,
        min_notice_min: DEFAULT_MIN_NOTICE_MIN,
      },
      { onConflict: 'account_id,name', ignoreDuplicates: true }
    );
    if (inserted.error) throw internal('no se pudo crear el consultorio por defecto', inserted.error);
    resources = await db
      .from('agenda_resources')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: true });
    if (resources.error) throw internal('no se pudieron leer los consultorios', resources.error);
  }

  let services = await db
    .from('agenda_services')
    .select('*')
    .eq('account_id', accountId)
    .order('created_at', { ascending: true });
  if (services.error) throw internal('no se pudieron leer los servicios', services.error);

  if ((services.data ?? []).length === 0) {
    const inserted = await db.from('agenda_services').upsert(
      {
        account_id: accountId,
        name: DEFAULT_SERVICE_NAME,
        duration_min: 30,
      },
      { onConflict: 'account_id,name', ignoreDuplicates: true }
    );
    if (inserted.error) throw internal('no se pudo crear el servicio por defecto', inserted.error);
    services = await db
      .from('agenda_services')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: true });
    if (services.error) throw internal('no se pudieron leer los servicios', services.error);
  }

  const activeResources = ((resources.data ?? []) as AgendaResourceRow[]).filter(
    (r) => r.is_active
  );
  const activeServices = ((services.data ?? []) as AgendaServiceRow[]).filter(
    (s) => s.is_active
  );
  return { resources: activeResources, services: activeServices };
}

function chooseResource(
  resources: AgendaResourceRow[],
  query: { resourceId?: string | null; resource?: string | null }
): AgendaResourceRow {
  if (resources.length === 0) {
    throw new AgendaError(
      'no_resource',
      'No hay un consultorio activo configurado para esta cuenta.',
      409
    );
  }
  if (query.resourceId) {
    if (!isUuid(query.resourceId)) {
      throw badRequest('resource_id no es un UUID válido.');
    }
    const found = resources.find((r) => r.id === query.resourceId);
    if (!found) throw new AgendaError('not_found', 'No encuentro ese consultorio.', 404);
    return found;
  }
  if (query.resource) {
    const wanted = query.resource.trim();
    const found = resources.find(
      (r) => r.name.localeCompare(wanted, 'es', { sensitivity: 'base' }) === 0
    );
    if (!found) throw new AgendaError('not_found', 'No encuentro ese consultorio.', 404);
    return found;
  }
  if (resources.length === 1) return resources[0];
  throw new AgendaError(
    'resource_required',
    'Indica el consultorio o doctor (resource_id o resource).',
    400
  );
}

function toAgendaServices(rows: AgendaServiceRow[]): AgendaService[] {
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    durationMin: s.duration_min,
    isActive: s.is_active,
  }));
}

// ------------------------------------------------------------
// Availability + offers
// ------------------------------------------------------------

export interface AvailabilityParams {
  date?: string | null;
  from?: string | null;
  to?: string | null;
  resourceId?: string | null;
  resource?: string | null;
  service?: string | null;
  preferredTime?: string | null;
  limit?: number | null;
  now?: Date;
}

export interface AvailabilityResult {
  resource: AgendaResourceRow;
  serviceName: string;
  durationMin: number;
  timezone: string;
  dates: string[];
  slots: Slot[];
  totalFree: number;
  limit: number;
}

export interface ManualAvailabilityInput {
  date: string;
  resourceId?: string | null;
  serviceId?: string | null;
  /** For a reschedule: reuse the appointment's resource, service and duration. */
  appointmentId?: string | null;
  now?: Date;
}

export interface ManualAvailabilityResult {
  resourceId: string;
  resourceName: string;
  serviceName: string;
  durationMin: number;
  timezone: string;
  date: string;
  slots: Slot[];
}

/**
 * Availability for staff-driven booking. Uses the manual 5-minute grid and
 * no minimum-notice delay, matching bookManualAppointment and the manual
 * reschedule flow.
 */
export async function getManualAvailability(
  db: SupabaseClient,
  accountId: string,
  input: ManualAvailabilityInput
): Promise<ManualAvailabilityResult> {
  const now = input.now ?? new Date();
  if (!input.date || !isValidDateString(input.date)) {
    throw badRequest('date debe tener formato YYYY-MM-DD.');
  }

  let resource: AgendaResourceRow;
  let serviceName: string;
  let durationMin: number;

  if (input.appointmentId) {
    if (!isUuid(input.appointmentId)) throw badRequest('appointment_id no es un UUID válido.');
    const appointment = await getAppointmentRow(db, accountId, input.appointmentId);
    if (!appointment) throw new AgendaError('not_found', 'No encuentro esa cita.', 404);
    if (!isActiveAppointmentStatus(appointment.status)) {
      throw new AgendaError('not_active', 'Esa cita ya no está vigente.', 409);
    }
    const found = await getResourceRow(db, accountId, appointment.resource_id);
    if (!found || !found.is_active) {
      throw new AgendaError('resource_unavailable', 'Ese consultorio ya no está activo.', 409);
    }
    resource = found;
    serviceName = appointment.service;
    durationMin = Math.round(
      (Date.parse(appointment.ends_at) - Date.parse(appointment.starts_at)) / 60_000
    );
    if (!Number.isFinite(durationMin) || durationMin <= 0) {
      throw badRequest('La cita no tiene una duración válida.');
    }
  } else {
    if (!isUuid(input.resourceId)) throw badRequest('resource_id no es un UUID válido.');
    if (!isUuid(input.serviceId)) throw badRequest('service_id no es un UUID válido.');
    const found = await getResourceRow(db, accountId, input.resourceId);
    if (!found || !found.is_active) {
      throw new AgendaError('resource_unavailable', 'Ese consultorio ya no está activo.', 409);
    }
    const { data: serviceData, error: serviceError } = await db
      .from('agenda_services')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', input.serviceId)
      .maybeSingle();
    if (serviceError) throw internal('no se pudo leer el servicio', serviceError);
    const service = serviceData as AgendaServiceRow | null;
    if (!service || !service.is_active) {
      throw new AgendaError('service_unavailable', 'Ese servicio ya no está activo.', 409);
    }
    resource = found;
    serviceName = service.name;
    durationMin = service.duration_min;
  }

  const dayStart = localDateTimeToUtc(input.date, '00:00', resource.timezone).toISOString();
  const dayEnd = localDateTimeToUtc(
    addDays(input.date, 1),
    '00:00',
    resource.timezone
  ).toISOString();
  const busy = await getBusyIntervals(
    db,
    accountId,
    resource.id,
    dayStart,
    dayEnd,
    input.appointmentId ?? undefined
  );
  const slots = slotsForDay({
    date: input.date,
    timezone: resource.timezone,
    workHours: validateWorkHours(resource.work_hours),
    durationMin,
    busy,
    now,
    minNoticeMin: 0,
    slotStepMin: 5,
  });

  return {
    resourceId: resource.id,
    resourceName: resource.name,
    serviceName,
    durationMin,
    timezone: resource.timezone,
    date: input.date,
    slots,
  };
}

async function getBusyIntervals(
  db: SupabaseClient,
  accountId: string,
  resourceId: string,
  fromIso: string,
  toIso: string,
  excludeAppointmentId?: string
): Promise<BusyInterval[]> {
  let appointments = db
    .from('appointments')
    .select('id, starts_at, ends_at')
    .eq('account_id', accountId)
    .eq('resource_id', resourceId)
    .in('status', [...ACTIVE_APPOINTMENT_STATUSES])
    .lt('starts_at', toIso)
    .gt('ends_at', fromIso);
  if (excludeAppointmentId) {
    appointments = appointments.neq('id', excludeAppointmentId);
  }
  const [appts, blocks] = await Promise.all([
    appointments,
    db
      .from('agenda_blocks')
      .select('starts_at, ends_at')
      .eq('account_id', accountId)
      .eq('resource_id', resourceId)
      .lt('starts_at', toIso)
      .gt('ends_at', fromIso),
  ]);
  if (appts.error) throw internal('no se pudieron leer las citas ocupadas', appts.error);
  if (blocks.error) throw internal('no se pudieron leer los bloqueos', blocks.error);

  const busy: BusyInterval[] = [];
  for (const r of (appts.data ?? []) as { starts_at: string; ends_at: string }[]) {
    busy.push({ startsAt: r.starts_at, endsAt: r.ends_at });
  }
  for (const r of (blocks.data ?? []) as { starts_at: string; ends_at: string }[]) {
    busy.push({ startsAt: r.starts_at, endsAt: r.ends_at });
  }
  return busy;
}

export async function computeAvailability(
  db: SupabaseClient,
  accountId: string,
  input: AvailabilityParams
): Promise<AvailabilityResult> {
  const now = input.now ?? new Date();
  const config = await ensureAgendaDefaults(db, accountId);
  const resource = chooseResource(config.resources, input);
  const service = resolveService(input.service ?? null, toAgendaServices(config.services));

  let dates: string[];
  try {
    dates = availabilityDates({
      date: input.date,
      from: input.from,
      to: input.to,
      timezone: resource.timezone,
      now,
    });
  } catch (error) {
    if (error instanceof AgendaInputError) throw badRequest(error.message);
    throw error;
  }
  if (input.preferredTime && hmToMinutes(input.preferredTime) === null) {
    throw badRequest('preferred_time debe tener formato HH:MM.');
  }
  if (input.limit !== undefined && input.limit !== null) {
    if (!Number.isFinite(input.limit) || input.limit <= 0) {
      throw badRequest('limit debe ser un entero positivo.');
    }
  }
  const limit = Math.min(
    Math.floor(input.limit ?? DEFAULT_OFFER_LIMIT),
    MAX_OFFER_LIMIT
  );

  const first = dates[0];
  const last = dates[dates.length - 1];
  const rangeStart = localDateTimeToUtc(first, '00:00', resource.timezone).toISOString();
  const rangeEnd = localDateTimeToUtc(
    addDays(last, 1),
    '00:00',
    resource.timezone
  ).toISOString();
  const busy = await getBusyIntervals(db, accountId, resource.id, rangeStart, rangeEnd);

  const workHours = validateWorkHours(resource.work_hours);
  const free = dates.flatMap((date) =>
    slotsForDay({
      date,
      timezone: resource.timezone,
      workHours,
      durationMin: service.durationMin,
      busy,
      now,
      minNoticeMin: resource.min_notice_min,
      slotStepMin: resource.slot_step_min,
    })
  );
  const slots = selectOfferSlots(free, limit, input.preferredTime ?? null);
  return {
    resource,
    serviceName: service.name,
    durationMin: service.durationMin,
    timezone: resource.timezone,
    dates,
    slots,
    totalFree: free.length,
    limit,
  };
}

export async function createOffer(
  db: SupabaseClient,
  accountId: string,
  availability: AvailabilityResult,
  now: Date = new Date()
): Promise<{ offerId: string; expiresAt: string } | null> {
  if (availability.slots.length === 0) return null;
  const offerId = randomUUID();
  const expiresAt = new Date(now.getTime() + OFFER_TTL_MINUTES * 60_000).toISOString();
  const rows = availability.slots.map((slot) => ({
    offer_id: offerId,
    account_id: accountId,
    resource_id: availability.resource.id,
    service: availability.serviceName,
    duration_min: availability.durationMin,
    starts_at: slot.startsAt,
    ends_at: slot.endsAt,
    expires_at: expiresAt,
  }));
  const { error } = await db.from('agenda_offers').insert(rows);
  if (error) throw internal('no se pudieron guardar los horarios ofrecidos', error);
  return { offerId, expiresAt };
}

async function fetchOffer(
  db: SupabaseClient,
  accountId: string,
  offerId: string,
  startsAt: string
): Promise<AgendaOffer | null> {
  if (!isUuid(offerId)) return null;
  const requestedMs = Date.parse(startsAt);
  if (!Number.isFinite(requestedMs)) return null;
  const { data, error } = await db
    .from('agenda_offers')
    .select('*')
    .eq('account_id', accountId)
    .eq('offer_id', offerId);
  if (error) throw internal('no se pudieron leer los horarios ofrecidos', error);
  const row = ((data ?? []) as AgendaOfferRow[]).find(
    (r) => Date.parse(r.starts_at) === requestedMs
  );
  if (!row) return null;
  return {
    offerId: row.offer_id,
    accountId: row.account_id,
    resourceId: row.resource_id,
    service: row.service,
    durationMin: row.duration_min,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    expiresAt: row.expires_at,
  };
}

function assertOfferValid(
  offer: AgendaOffer | null,
  params: { accountId: string; offerId: string; startsAt: string; now: Date }
): AgendaOffer {
  const check = validateOfferForBooking(offer, params);
  if (!check.ok) {
    throw new AgendaError(
      check.code,
      check.message,
      check.code === 'offer_expired' ? 409 : 400
    );
  }
  return offer as AgendaOffer;
}

async function assertSlotFree(
  db: SupabaseClient,
  accountId: string,
  resource: AgendaResourceRow,
  durationMin: number,
  startsAt: string,
  now: Date,
  excludeAppointmentId?: string,
  overrides?: { slotStepMin?: number; minNoticeMin?: number }
): Promise<void> {
  const startMs = Date.parse(startsAt);
  if (!Number.isFinite(startMs)) throw badRequest('starts_at no es una fecha válida.');
  const day = formatLocalDateTime(new Date(startMs), resource.timezone).date;
  const dayStart = localDateTimeToUtc(day, '00:00', resource.timezone).toISOString();
  const dayEnd = localDateTimeToUtc(
    addDays(day, 1),
    '00:00',
    resource.timezone
  ).toISOString();
  const busy = await getBusyIntervals(
    db,
    accountId,
    resource.id,
    dayStart,
    dayEnd,
    excludeAppointmentId
  );
  const free = slotsForDay({
    date: day,
    timezone: resource.timezone,
    workHours: validateWorkHours(resource.work_hours),
    durationMin,
    busy,
    now,
    minNoticeMin: overrides?.minNoticeMin ?? resource.min_notice_min,
    slotStepMin: overrides?.slotStepMin ?? resource.slot_step_min,
  });
  if (!free.some((s) => Date.parse(s.startsAt) === startMs)) {
    throw new AgendaError('slot_unavailable', 'Ese horario ya no está disponible.', 409);
  }
}

// ------------------------------------------------------------
// Appointments
// ------------------------------------------------------------

export interface BookInput {
  phone: string;
  name?: string | null;
  offerId: string;
  startsAt: string;
  notes?: string | null;
  source?: AgendaSource | null;
  now?: Date;
}

export async function bookFromOffer(
  db: SupabaseClient,
  accountId: string,
  input: BookInput
): Promise<AppointmentView> {
  const now = input.now ?? new Date();
  if (!input.offerId || !input.startsAt) {
    throw badRequest('Faltan offer_id y starts_at.');
  }
  const offer = assertOfferValid(
    await fetchOffer(db, accountId, input.offerId, input.startsAt),
    { accountId, offerId: input.offerId, startsAt: input.startsAt, now }
  );
  const resource = await getResourceRow(db, accountId, offer.resourceId);
  if (!resource || !resource.is_active) {
    throw new AgendaError('resource_unavailable', 'Ese consultorio ya no está activo.', 409);
  }
  const phone = requirePhone(input.phone);
  await assertSlotFree(db, accountId, resource, offer.durationMin, offer.startsAt, now);
  const contactId = await ensureContact(db, accountId, phone, input.name);
  const notes = (input.notes ?? '').trim().slice(0, MAX_NOTES) || null;

  const { data, error } = await db
    .from('appointments')
    .insert({
      account_id: accountId,
      resource_id: offer.resourceId,
      contact_id: contactId,
      service: offer.service,
      starts_at: offer.startsAt,
      ends_at: offer.endsAt,
      status: 'scheduled',
      notes,
      created_by: normalizeSource(input.source),
    })
    .select('*')
    .single();

  if (error || !data) {
    if (isOverlapError(error)) {
      throw new AgendaError('slot_taken', 'Ese horario se acaba de ocupar.', 409);
    }
    throw internal('no se pudo guardar la cita', error);
  }
  const contact = await getContactSummary(db, contactId);
  const appointment = data as AppointmentRow;
  try {
    await syncAppointmentToGoogle(accountId, appointment.id);
  } catch {
    // Google is a mirror: an appointment must still succeed if the sync fails.
  }
  return serializeAppointment(
    appointment,
    { id: resource.id, name: resource.name, timezone: resource.timezone },
    contact
  );
}

export interface ManualBookInput {
  contactId: string;
  resourceId: string;
  serviceId: string;
  startsAt: string;
  notes?: string | null;
  now?: Date;
}

/**
 * Creates an appointment from the dashboard for an existing contact.
 * Staff get a 5-minute manual grid and no minimum-notice delay; work
 * hours, blocks and overlapping active appointments still apply.
 */
export async function bookManualAppointment(
  db: SupabaseClient,
  accountId: string,
  input: ManualBookInput
): Promise<AppointmentView> {
  const now = input.now ?? new Date();
  if (!isUuid(input.contactId)) throw badRequest('contact_id no es un UUID válido.');
  if (!isUuid(input.resourceId)) throw badRequest('resource_id no es un UUID válido.');
  if (!isUuid(input.serviceId)) throw badRequest('service_id no es un UUID válido.');

  const contact = await getContactSummary(db, input.contactId);
  if (!contact) {
    throw new AgendaError('not_found', 'No encuentro ese contacto.', 404);
  }
  const resource = await getResourceRow(db, accountId, input.resourceId);
  if (!resource || !resource.is_active) {
    throw new AgendaError('resource_unavailable', 'Ese consultorio ya no está activo.', 409);
  }

  const { data: serviceData, error: serviceError } = await db
    .from('agenda_services')
    .select('*')
    .eq('account_id', accountId)
    .eq('id', input.serviceId)
    .maybeSingle();
  if (serviceError) throw internal('no se pudo leer el servicio', serviceError);
  const service = serviceData as AgendaServiceRow | null;
  if (!service || !service.is_active) {
    throw new AgendaError('service_unavailable', 'Ese servicio ya no está activo.', 409);
  }

  const startMs = Date.parse(input.startsAt);
  if (!Number.isFinite(startMs)) throw badRequest('starts_at no es una fecha válida.');
  const startsAt = new Date(startMs).toISOString();
  await assertSlotFree(db, accountId, resource, service.duration_min, startsAt, now, undefined, {
    slotStepMin: 5,
    minNoticeMin: 0,
  });

  const endsAt = new Date(startMs + service.duration_min * 60_000).toISOString();
  const notes = (input.notes ?? '').trim().slice(0, MAX_NOTES) || null;

  const { data, error } = await db
    .from('appointments')
    .insert({
      account_id: accountId,
      resource_id: resource.id,
      contact_id: input.contactId,
      service: service.name,
      starts_at: startsAt,
      ends_at: endsAt,
      status: 'scheduled',
      notes,
      created_by: 'operator',
    })
    .select('*')
    .single();

  if (error || !data) {
    if (isOverlapError(error)) {
      throw new AgendaError('slot_taken', 'Ese horario se acaba de ocupar.', 409);
    }
    throw internal('no se pudo guardar la cita', error);
  }

  const appointment = data as AppointmentRow;
  try {
    await syncAppointmentToGoogle(accountId, appointment.id);
  } catch {
    // Google is a mirror: an appointment must still succeed if the sync fails.
  }
  return serializeAppointment(
    appointment,
    { id: resource.id, name: resource.name, timezone: resource.timezone },
    contact
  );
}

export interface RescheduleInput {
  offerId: string;
  startsAt: string;
  source?: AgendaSource | null;
  now?: Date;
}

export interface ManualRescheduleInput {
  startsAt: string;
  now?: Date;
}

async function getAppointmentRow(
  db: SupabaseClient,
  accountId: string,
  appointmentId: string
): Promise<AppointmentRow | null> {
  if (!isUuid(appointmentId)) return null;
  const { data, error } = await db
    .from('appointments')
    .select('*')
    .eq('account_id', accountId)
    .eq('id', appointmentId)
    .maybeSingle();
  if (error) throw internal('no se pudo leer la cita', error);
  return (data as AppointmentRow | null) ?? null;
}

export async function rescheduleFromOffer(
  db: SupabaseClient,
  accountId: string,
  appointmentId: string,
  input: RescheduleInput
): Promise<AppointmentView> {
  const now = input.now ?? new Date();
  const old = await getAppointmentRow(db, accountId, appointmentId);
  if (!old) throw new AgendaError('not_found', 'No encuentro esa cita.', 404);
  if (!isActiveAppointmentStatus(old.status)) {
    throw new AgendaError('not_active', 'Esa cita ya no está vigente.', 409);
  }
  const offer = assertOfferValid(
    await fetchOffer(db, accountId, input.offerId, input.startsAt),
    { accountId, offerId: input.offerId, startsAt: input.startsAt, now }
  );
  if (offer.resourceId !== old.resource_id) {
    throw new AgendaError(
      'resource_mismatch',
      'La cita se reagenda con el mismo consultorio o doctor.',
      400
    );
  }
  const oldDurationMin = Math.round(
    (Date.parse(old.ends_at) - Date.parse(old.starts_at)) / 60_000
  );
  if (offer.durationMin !== oldDurationMin || offer.service !== old.service) {
    throw new AgendaError(
      'service_mismatch',
      'Para reagendar, consulta disponibilidad con el mismo servicio y duración de la cita.',
      409
    );
  }
  const resource = await getResourceRow(db, accountId, old.resource_id);
  if (!resource || !resource.is_active) {
    throw new AgendaError('resource_unavailable', 'Ese consultorio ya no está activo.', 409);
  }
  await assertSlotFree(
    db,
    accountId,
    resource,
    oldDurationMin,
    offer.startsAt,
    now,
    old.id
  );

  const { data, error } = await db
    .rpc('agenda_reschedule_appointment', {
      p_account_id: accountId,
      p_appointment_id: old.id,
      p_starts_at: offer.startsAt,
      p_ends_at: offer.endsAt,
      p_created_by: normalizeSource(input.source),
    })
    .single();

  if (error || !data) {
    if (isOverlapError(error)) {
      throw new AgendaError('slot_taken', 'Ese horario se acaba de ocupar.', 409);
    }
    const text = `${(error as { message?: string })?.message ?? ''} ${
      (error as { details?: string })?.details ?? ''
    }`;
    if (text.includes('appointment_not_found')) {
      throw new AgendaError('not_found', 'No encuentro esa cita.', 404);
    }
    if (text.includes('appointment_not_active')) {
      throw new AgendaError('not_active', 'Esa cita ya no está vigente.', 409);
    }
    throw internal('no se pudo reagendar la cita', error);
  }
  const contact = await getContactSummary(db, old.contact_id);
  try {
    await syncAppointmentToGoogle(accountId, old.id);
    await syncAppointmentToGoogle(accountId, (data as AppointmentRow).id);
  } catch {
    // Google is a mirror: a reschedule must still succeed if the sync fails.
  }
  return serializeAppointment(
    data as AppointmentRow,
    { id: resource.id, name: resource.name, timezone: resource.timezone },
    contact
  );
}

/**
 * Staff-driven reschedule. Keeps the same contact, resource, service and
 * duration; the old appointment is cancelled and the new one created in a
 * single transaction by agenda_reschedule_appointment.
 */
export async function rescheduleManualAppointment(
  db: SupabaseClient,
  accountId: string,
  appointmentId: string,
  input: ManualRescheduleInput
): Promise<AppointmentView> {
  const now = input.now ?? new Date();
  const old = await getAppointmentRow(db, accountId, appointmentId);
  if (!old) throw new AgendaError('not_found', 'No encuentro esa cita.', 404);
  if (!isActiveAppointmentStatus(old.status)) {
    throw new AgendaError('not_active', 'Esa cita ya no está vigente.', 409);
  }
  const resource = await getResourceRow(db, accountId, old.resource_id);
  if (!resource || !resource.is_active) {
    throw new AgendaError('resource_unavailable', 'Ese consultorio ya no está activo.', 409);
  }
  const durationMin = Math.round(
    (Date.parse(old.ends_at) - Date.parse(old.starts_at)) / 60_000
  );
  if (!Number.isFinite(durationMin) || durationMin <= 0) {
    throw badRequest('La cita no tiene una duración válida.');
  }
  const startMs = Date.parse(input.startsAt);
  if (!Number.isFinite(startMs)) throw badRequest('starts_at no es una fecha válida.');
  const startsAt = new Date(startMs).toISOString();
  await assertSlotFree(db, accountId, resource, durationMin, startsAt, now, old.id, {
    slotStepMin: 5,
    minNoticeMin: 0,
  });
  const endsAt = new Date(startMs + durationMin * 60_000).toISOString();

  const { data, error } = await db
    .rpc('agenda_reschedule_appointment', {
      p_account_id: accountId,
      p_appointment_id: old.id,
      p_starts_at: startsAt,
      p_ends_at: endsAt,
      p_created_by: 'operator',
    })
    .single();

  if (error || !data) {
    if (isOverlapError(error)) {
      throw new AgendaError('slot_taken', 'Ese horario se acaba de ocupar.', 409);
    }
    const text = `${(error as { message?: string })?.message ?? ''} ${
      (error as { details?: string })?.details ?? ''
    }`;
    if (text.includes('appointment_not_found')) {
      throw new AgendaError('not_found', 'No encuentro esa cita.', 404);
    }
    if (text.includes('appointment_not_active')) {
      throw new AgendaError('not_active', 'Esa cita ya no está vigente.', 409);
    }
    throw internal('no se pudo reagendar la cita', error);
  }

  const contact = await getContactSummary(db, old.contact_id);
  try {
    await syncAppointmentToGoogle(accountId, old.id);
    await syncAppointmentToGoogle(accountId, (data as AppointmentRow).id);
  } catch {
    // Google is a mirror: a reschedule must still succeed if the sync fails.
  }
  return serializeAppointment(
    data as AppointmentRow,
    { id: resource.id, name: resource.name, timezone: resource.timezone },
    contact
  );
}

export async function cancelAppointment(
  db: SupabaseClient,
  accountId: string,
  appointmentId: string
): Promise<AppointmentView> {
  const old = await getAppointmentRow(db, accountId, appointmentId);
  if (!old) throw new AgendaError('not_found', 'No encuentro esa cita.', 404);
  if (!isActiveAppointmentStatus(old.status)) {
    throw new AgendaError('not_active', 'Esa cita ya no está vigente.', 409);
  }
  const { data, error } = await db
    .from('appointments')
    .update({
      status: 'cancelled',
      google_sync_pending: old.google_sync_pending || Boolean(old.google_event_id),
    })
    .eq('account_id', accountId)
    .eq('id', appointmentId)
    .select('*')
    .single();
  if (error || !data) throw internal('no se pudo cancelar la cita', error);
  const row = data as AppointmentRow;
  const resource = await getResourceSummary(db, accountId, row.resource_id);
  const contact = await getContactSummary(db, row.contact_id);
  try {
    await syncAppointmentToGoogle(accountId, row.id);
  } catch {
    // Google is a mirror: a cancellation must still succeed if the sync fails.
  }
  return serializeAppointment(row, resource, contact);
}

export interface ListAppointmentsParams {
  phone?: string | null;
  contactId?: string | null;
  status?: string | null;
  from?: string | null;
  to?: string | null;
  limit?: number | null;
  order?: 'asc' | 'desc';
  /** Only scheduled/rescheduled appointments. */
  activeOnly?: boolean;
}

const APPOINTMENT_STATUSES: readonly AppointmentStatus[] = [
  'scheduled',
  'rescheduled',
  'cancelled',
  'completed',
  'no_show',
];

export async function listAppointments(
  db: SupabaseClient,
  accountId: string,
  params: ListAppointmentsParams = {}
): Promise<AppointmentView[]> {
  let contactId = params.contactId ?? null;
  if (params.phone) {
    const phone = requirePhone(params.phone);
    const existing = await findExistingContact(db, accountId, phone);
    if (!existing) return [];
    contactId = existing.id;
  }
  if (contactId && !isUuid(contactId)) {
    throw badRequest('contact_id no es un UUID válido.');
  }
  if (params.status && !APPOINTMENT_STATUSES.includes(params.status as AppointmentStatus)) {
    throw badRequest('status no es un estado de cita válido.');
  }
  let fromIso: string | null = null;
  let toIso: string | null = null;
  if (params.from) {
    const ms = Date.parse(params.from);
    if (!Number.isFinite(ms)) throw badRequest('from no es una fecha válida.');
    fromIso = new Date(ms).toISOString();
  }
  if (params.to) {
    const ms = Date.parse(params.to);
    if (!Number.isFinite(ms)) throw badRequest('to no es una fecha válida.');
    toIso = new Date(ms).toISOString();
  }
  if (fromIso && toIso && fromIso >= toIso) {
    throw badRequest('from debe ser anterior a to.');
  }
  const limitRaw = params.limit ?? 50;
  if (!Number.isFinite(limitRaw) || limitRaw <= 0) {
    throw badRequest('limit debe ser un entero positivo.');
  }
  const limit = Math.min(Math.floor(limitRaw), 100);

  let query = db.from('appointments').select('*').eq('account_id', accountId);
  if (contactId) query = query.eq('contact_id', contactId);
  if (params.status) query = query.eq('status', params.status);
  if (params.activeOnly) {
    query = query.in('status', [...ACTIVE_APPOINTMENT_STATUSES]);
  }
  if (fromIso) query = query.gte('starts_at', fromIso);
  if (toIso) query = query.lt('starts_at', toIso);
  query = query
    .order('starts_at', { ascending: params.order !== 'desc' })
    .limit(limit);

  const { data, error } = await query;
  if (error) throw internal('no se pudieron listar las citas', error);
  const rows = (data ?? []) as AppointmentRow[];
  if (rows.length === 0) return [];

  const resourceIds = [...new Set(rows.map((r) => r.resource_id))];
  const contactIds = [...new Set(rows.map((r) => r.contact_id))];
  const [resources, contacts] = await Promise.all([
    db.from('agenda_resources').select('id, name, timezone').in('id', resourceIds),
    db.from('contacts').select('id, name, phone').in('id', contactIds),
  ]);
  const resourceMap = new Map<string, ResourceSummary>();
  for (const r of (resources.data ?? []) as ResourceSummary[]) resourceMap.set(r.id, r);
  const contactMap = new Map<string, ContactSummary>();
  for (const c of (contacts.data ?? []) as ContactSummary[]) contactMap.set(c.id, c);

  return rows.map((row) =>
    serializeAppointment(
      row,
      resourceMap.get(row.resource_id) ?? null,
      contactMap.get(row.contact_id) ?? null
    )
  );
}

// ------------------------------------------------------------
// Recados
// ------------------------------------------------------------

export interface AgendaMessageInput {
  phone: string;
  name?: string | null;
  text: string;
  resourceId?: string | null;
  source?: AgendaSource | null;
}

export function serializeAgendaMessage(
  row: AgendaMessageRow,
  contact?: ContactSummary | null
): AgendaMessageView {
  return { ...row, contact: contact ?? null };
}

export async function recordAgendaMessage(
  db: SupabaseClient,
  accountId: string,
  input: AgendaMessageInput
): Promise<AgendaMessageView> {
  const phone = requirePhone(input.phone);
  const text = (input.text ?? '').trim();
  if (!text) throw badRequest('El recado no puede estar vacío.');
  if (text.length > MAX_MESSAGE) {
    throw badRequest(`El recado no puede superar ${MAX_MESSAGE} caracteres.`);
  }
  let resourceId: string | null = null;
  if (input.resourceId) {
    if (!isUuid(input.resourceId)) throw badRequest('resource_id no es un UUID válido.');
    const resource = await getResourceRow(db, accountId, input.resourceId);
    if (!resource) throw new AgendaError('not_found', 'No encuentro ese consultorio.', 404);
    resourceId = resource.id;
  }
  const contactId = await ensureContact(db, accountId, phone, input.name);
  const { data, error } = await db
    .from('agenda_messages')
    .insert({
      account_id: accountId,
      contact_id: contactId,
      resource_id: resourceId,
      text,
      created_by: normalizeSource(input.source),
    })
    .select('*')
    .single();
  if (error || !data) throw internal('no se pudo guardar el recado', error);
  const contact = await getContactSummary(db, contactId);
  return serializeAgendaMessage(data as AgendaMessageRow, contact);
}

export async function listAgendaMessages(
  db: SupabaseClient,
  accountId: string,
  params: { phone?: string | null; limit?: number | null } = {}
): Promise<AgendaMessageView[]> {
  let contactId: string | null = null;
  if (params.phone) {
    const phone = requirePhone(params.phone);
    const existing = await findExistingContact(db, accountId, phone);
    if (!existing) return [];
    contactId = existing.id;
  }
  const limitRaw = params.limit ?? 50;
  if (!Number.isFinite(limitRaw) || limitRaw <= 0) {
    throw badRequest('limit debe ser un entero positivo.');
  }
  const limit = Math.min(Math.floor(limitRaw), 100);
  let query = db
    .from('agenda_messages')
    .select('*')
    .eq('account_id', accountId);
  if (contactId) query = query.eq('contact_id', contactId);
  query = query.order('created_at', { ascending: false }).limit(limit);
  const { data, error } = await query;
  if (error) throw internal('no se pudieron listar los recados', error);
  const rows = (data ?? []) as AgendaMessageRow[];
  if (rows.length === 0) return [];
  const contactIds = [...new Set(rows.map((r) => r.contact_id))];
  const contacts = await db
    .from('contacts')
    .select('id, name, phone')
    .in('id', contactIds);
  const map = new Map<string, ContactSummary>();
  for (const c of (contacts.data ?? []) as ContactSummary[]) map.set(c.id, c);
  return rows.map((row) =>
    serializeAgendaMessage(row, map.get(row.contact_id) ?? null)
  );
}
