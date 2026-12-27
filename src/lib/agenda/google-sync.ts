// ============================================================
// Bidirectional agenda <-> Google Calendar sync.
//
// Push (CRM -> Google):
//   Every appointment has a deterministic Google event id derived from
//   its UUID. Active appointments are created/updated; cancelled ones
//   are deleted. A failure marks google_sync_pending so the cron sweep
//   retries it without blocking the booking itself.
//
// Pull (Google -> CRM):
//   Events matching a CRM appointment update its time or cancel it.
//   External Google events are imported as agenda_blocks (busy time,
//   visible in the Agenda) and never become patient appointments.
//
// Uses Google's incremental sync token. A 410 GONE resets to a full
// sync over the import window.
// ============================================================

import { randomBytes } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  GoogleApiError,
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  listGoogleCalendarEvents,
  listGoogleCalendars,
  updateGoogleCalendarEvent,
  type GoogleCalendarEvent,
  type GoogleEventInput,
} from '@/lib/google-calendar/api';
import {
  getActiveGoogleConnection,
  getGoogleAccessTokenForConnection,
  isGoogleOAuthConfigured,
  type GoogleCalendarConnectionRow,
} from '@/lib/google-calendar/oauth';
import { supabaseAdmin } from '@/lib/flows/admin-client';

import { isActiveAppointmentStatus } from './rules';
import { DEFAULT_TIMEZONE, localDateTimeToUtc } from './schedule';

const IMPORT_WINDOW_DAYS = 120;
const BACKFILL_WINDOW_DAYS = 180;

export class GoogleCalendarSwitchError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'GoogleCalendarSwitchError';
    this.status = status;
  }
}

type AppointmentSyncRow = {
  id: string;
  account_id: string;
  resource_id: string;
  contact_id: string;
  service: string;
  starts_at: string;
  ends_at: string;
  status: string;
  notes: string | null;
  created_by: string;
  google_event_id: string | null;
  google_sync_pending: boolean;
};

type AppointmentEventRow = Pick<
  AppointmentSyncRow,
  | 'id'
  | 'status'
  | 'starts_at'
  | 'ends_at'
  | 'google_event_id'
  | 'google_sync_pending'
  | 'contact_id'
  | 'resource_id'
  | 'service'
>;

type ImportedBlock = {
  id: string;
  google_event_id: string;
  starts_at: string;
  ends_at: string;
  reason: string | null;
  resource_id: string;
};

type ResourceRow = { id: string; name: string; timezone: string };

type ContactRow = { name: string | null; phone: string | null };

type EventInterval = { start: string; end: string; allDay: boolean };

export type AppointmentSyncOutcome =
  | 'created'
  | 'updated'
  | 'deleted'
  | 'failed'
  | 'skipped'
  | 'missing';

export interface GoogleSyncSummary {
  skipped: boolean;
  reason?: string;
  pushed: number;
  pulled: number;
  fullSync: boolean;
  blocksUpserted: number;
  blocksDeleted: number;
  appointmentsUpdated: number;
  errors: string[];
}

/**
 * Google event ids allow 0-9 and a-v. A UUID is hex, so stripping the
 * hyphens gives a stable valid id of 32 characters.
 */
export function googleEventIdForAppointment(appointmentId: string): string {
  const id = appointmentId.replace(/[^0-9a-f]/gi, '').toLowerCase();
  if (id.length < 5) {
    throw new Error('Appointment id cannot be mapped to a Google event id.');
  }
  return id;
}

/**
 * A migration must not reuse the deleted event's id in its destination
 * calendar: Google keeps the deleted event as a cancelled tombstone and
 * a later full sync would misread it as "the appointment was cancelled".
 */
export function freshGoogleEventIdForAppointment(appointmentId: string): string {
  return `${googleEventIdForAppointment(appointmentId)}${randomBytes(8).toString('hex')}`;
}

function isNotFound(error: unknown): boolean {
  return (
    error instanceof GoogleApiError &&
    (error.status === 404 || error.status === 410)
  );
}

function isConflict(error: unknown): boolean {
  return error instanceof GoogleApiError && error.status === 409;
}

function eventInterval(
  event: GoogleCalendarEvent,
  timezone: string
): EventInterval | null {
  const startDateTime = event.start?.dateTime;
  const endDateTime = event.end?.dateTime;
  if (startDateTime && endDateTime) {
    const start = Date.parse(startDateTime);
    const end = Date.parse(endDateTime);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      return {
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
        allDay: false,
      };
    }
    return null;
  }

  const startDate = event.start?.date;
  const endDate = event.end?.date;
  if (startDate && endDate) {
    try {
      const start = localDateTimeToUtc(startDate, '00:00', timezone).toISOString();
      const end = localDateTimeToUtc(endDate, '00:00', timezone).toISOString();
      if (Date.parse(end) > Date.parse(start)) {
        return { start, end, allDay: true };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function appointmentEventDescription(notes?: string | null): string {
  const clean = notes?.trim();
  return [
    'Cita confirmada.',
    clean ? `Notas: ${clean}` : null,
    'Los cambios de horario o cancelación se actualizan automáticamente.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildEventBody(
  row: AppointmentSyncRow,
  contact: ContactRow | null,
  timezone: string
): GoogleEventInput {
  const contactLabel =
    contact?.name?.trim() || contact?.phone?.trim() || 'Paciente';
  return {
    summary: `${row.service} · ${contactLabel}`,
    description: appointmentEventDescription(row.notes),
    start: { dateTime: new Date(row.starts_at).toISOString(), timeZone: timezone },
    end: { dateTime: new Date(row.ends_at).toISOString(), timeZone: timezone },
  };
}

async function loadResource(
  db: SupabaseClient,
  accountId: string,
  resourceId: string
): Promise<ResourceRow | null> {
  const { data } = await db
    .from('agenda_resources')
    .select('id, name, timezone')
    .eq('account_id', accountId)
    .eq('id', resourceId)
    .maybeSingle();
  return (data as ResourceRow | null) ?? null;
}

async function loadContact(
  db: SupabaseClient,
  accountId: string,
  contactId: string
): Promise<ContactRow | null> {
  const { data } = await db
    .from('contacts')
    .select('name, phone')
    .eq('account_id', accountId)
    .eq('id', contactId)
    .maybeSingle();
  return (data as ContactRow | null) ?? null;
}

async function markPending(
  db: SupabaseClient,
  accountId: string,
  appointmentId: string,
  pending: boolean
): Promise<void> {
  await db
    .from('appointments')
    .update({ google_sync_pending: pending })
    .eq('account_id', accountId)
    .eq('id', appointmentId);
}

async function pushEvent(
  accessToken: string,
  connection: GoogleCalendarConnectionRow,
  eventId: string,
  body: GoogleEventInput,
  hasExistingEvent: boolean
): Promise<AppointmentSyncOutcome> {
  if (hasExistingEvent) {
    try {
      await updateGoogleCalendarEvent(accessToken, connection.calendar_id, eventId, body);
      return 'updated';
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }
  try {
    await createGoogleCalendarEvent(accessToken, connection.calendar_id, body, eventId);
    return 'created';
  } catch (error) {
    if (!isConflict(error)) throw error;
  }
  // The event id already exists (a previous attempt succeeded but its
  // response was lost). Reconcile by updating it.
  await updateGoogleCalendarEvent(accessToken, connection.calendar_id, eventId, body);
  return 'updated';
}

async function syncAppointmentWithConnection(
  db: SupabaseClient,
  connection: GoogleCalendarConnectionRow,
  appointmentId: string
): Promise<AppointmentSyncOutcome> {
  const { data: appointmentData, error: readError } = await db
    .from('appointments')
    .select(
      'id, account_id, resource_id, contact_id, service, starts_at, ends_at, status, notes, created_by, google_event_id, google_sync_pending'
    )
    .eq('account_id', connection.account_id)
    .eq('id', appointmentId)
    .maybeSingle();
  if (readError) throw new Error(`No se pudo leer la cita para Google: ${readError.message}`);
  if (!appointmentData) return 'missing';
  const appointment = appointmentData as AppointmentSyncRow;

  if (isActiveAppointmentStatus(appointment.status)) {
    try {
      const accessToken = await getGoogleAccessTokenForConnection(db, connection);
      const eventId =
        appointment.google_event_id ?? googleEventIdForAppointment(appointment.id);
      const [resource, contact] = await Promise.all([
        loadResource(db, appointment.account_id, appointment.resource_id),
        loadContact(db, appointment.account_id, appointment.contact_id),
      ]);
      const body = buildEventBody(
        appointment,
        contact,
        resource?.timezone ?? DEFAULT_TIMEZONE
      );
      const outcome = await pushEvent(
        accessToken,
        connection,
        eventId,
        body,
        Boolean(appointment.google_event_id)
      );
      await db
        .from('appointments')
        .update({ google_event_id: eventId, google_sync_pending: false })
        .eq('account_id', appointment.account_id)
        .eq('id', appointment.id);
      return outcome;
    } catch (error) {
      console.error(
        `[google-sync] no se pudo copiar la cita ${appointment.id}:`,
        error instanceof Error ? error.message : error
      );
      await markPending(db, appointment.account_id, appointment.id, true);
      return 'failed';
    }
  }

  if (appointment.status === 'cancelled') {
    if (!appointment.google_event_id) {
      if (appointment.google_sync_pending) {
        await markPending(db, appointment.account_id, appointment.id, false);
      }
      return 'skipped';
    }
    try {
      const accessToken = await getGoogleAccessTokenForConnection(db, connection);
      await deleteGoogleCalendarEvent(
        accessToken,
        connection.calendar_id,
        appointment.google_event_id
      );
      await db
        .from('appointments')
        .update({ google_event_id: null, google_sync_pending: false })
        .eq('account_id', appointment.account_id)
        .eq('id', appointment.id);
      return 'deleted';
    } catch (error) {
      console.error(
        `[google-sync] no se pudo borrar el evento de la cita ${appointment.id}:`,
        error instanceof Error ? error.message : error
      );
      await markPending(db, appointment.account_id, appointment.id, true);
      return 'failed';
    }
  }

  return 'skipped';
}

/** Push one appointment. Never throws: agenda mutations must not fail on Google. */
export async function syncAppointmentToGoogle(
  accountId: string,
  appointmentId: string
): Promise<AppointmentSyncOutcome> {
  if (!isGoogleOAuthConfigured()) return 'skipped';
  try {
    const db = supabaseAdmin();
    const connection = await getActiveGoogleConnection(db, accountId);
    if (!connection) return 'skipped';
    return await syncAppointmentWithConnection(db, connection, appointmentId);
  } catch (error) {
    console.error(
      `[google-sync] fallo general con la cita ${appointmentId}:`,
      error instanceof Error ? error.message : error
    );
    return 'failed';
  }
}

async function loadAppointmentEventMap(
  db: SupabaseClient,
  accountId: string,
  windowStart: string,
  windowEnd: string
): Promise<Map<string, AppointmentEventRow>> {
  const select =
    'id, status, starts_at, ends_at, google_event_id, google_sync_pending, contact_id, resource_id, service';
  const [withGoogle, inWindow] = await Promise.all([
    db
      .from('appointments')
      .select(select)
      .eq('account_id', accountId)
      .not('google_event_id', 'is', null),
    db
      .from('appointments')
      .select(select)
      .eq('account_id', accountId)
      .gte('starts_at', windowStart)
      .lt('starts_at', windowEnd),
  ]);
  if (withGoogle.error) {
    throw new Error(`No se pudieron leer las citas con Google: ${withGoogle.error.message}`);
  }
  if (inWindow.error) {
    throw new Error(`No se pudieron leer las citas de la agenda: ${inWindow.error.message}`);
  }

  const rows = new Map<string, AppointmentEventRow>();
  for (const row of [
    ...((withGoogle.data ?? []) as AppointmentEventRow[]),
    ...((inWindow.data ?? []) as AppointmentEventRow[]),
  ]) {
    rows.set(row.id, row);
  }

  const byEventId = new Map<string, AppointmentEventRow>();
  for (const row of rows.values()) {
    if (row.google_event_id) {
      byEventId.set(row.google_event_id, row);
      continue;
    }
    try {
      const derived = googleEventIdForAppointment(row.id);
      if (!byEventId.has(derived)) byEventId.set(derived, row);
    } catch {
      // ignore malformed ids
    }
  }
  return byEventId;
}

async function loadImportedBlocks(
  db: SupabaseClient,
  accountId: string
): Promise<Map<string, ImportedBlock>> {
  const { data, error } = await db
    .from('agenda_blocks')
    .select('id, google_event_id, starts_at, ends_at, reason, resource_id')
    .eq('account_id', accountId)
    .not('google_event_id', 'is', null);
  if (error) throw new Error(`No se pudieron leer los bloqueos de Google: ${error.message}`);
  const map = new Map<string, ImportedBlock>();
  for (const row of (data ?? []) as ImportedBlock[]) {
    if (row.google_event_id) map.set(row.google_event_id, row);
  }
  return map;
}

async function clearImportedBlocks(
  db: SupabaseClient,
  accountId: string
): Promise<void> {
  const { error } = await db
    .from('agenda_blocks')
    .delete()
    .eq('account_id', accountId)
    .not('google_event_id', 'is', null);
  if (error) throw new Error(`No se pudieron limpiar los bloqueos de Google: ${error.message}`);
}

async function defaultResource(
  db: SupabaseClient,
  accountId: string
): Promise<ResourceRow | null> {
  const { data } = await db
    .from('agenda_resources')
    .select('id, name, timezone')
    .eq('account_id', accountId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  return (data as ResourceRow | null) ?? null;
}

async function upsertImportedBlock(
  db: SupabaseClient,
  accountId: string,
  connection: GoogleCalendarConnectionRow,
  resourceId: string,
  blockMap: Map<string, ImportedBlock>,
  event: GoogleCalendarEvent,
  interval: EventInterval
): Promise<'inserted' | 'updated' | 'unchanged'> {
  const existing = blockMap.get(event.id);
  const reason = event.summary?.trim() || 'Google Calendar';

  if (existing) {
    if (
      Date.parse(existing.starts_at) === Date.parse(interval.start) &&
      Date.parse(existing.ends_at) === Date.parse(interval.end) &&
      existing.reason === reason &&
      existing.resource_id === resourceId
    ) {
      return 'unchanged';
    }
    const { error } = await db
      .from('agenda_blocks')
      .update({
        starts_at: interval.start,
        ends_at: interval.end,
        reason,
        resource_id: resourceId,
        google_calendar_id: connection.calendar_id,
      })
      .eq('account_id', accountId)
      .eq('id', existing.id);
    if (error) throw new Error(`No se pudo actualizar el bloqueo de Google: ${error.message}`);
    blockMap.set(event.id, {
      ...existing,
      starts_at: interval.start,
      ends_at: interval.end,
      reason,
      resource_id: resourceId,
    });
    return 'updated';
  }

  const { data, error } = await db
    .from('agenda_blocks')
    .insert({
      account_id: accountId,
      resource_id: resourceId,
      starts_at: interval.start,
      ends_at: interval.end,
      reason,
      google_event_id: event.id,
      google_calendar_id: connection.calendar_id,
    })
    .select('id, google_event_id, starts_at, ends_at, reason, resource_id')
    .single();
  if (error) {
    if (error.code === '23505') {
      const retry = await db
        .from('agenda_blocks')
        .select('id, google_event_id, starts_at, ends_at, reason, resource_id')
        .eq('account_id', accountId)
        .eq('google_event_id', event.id)
        .maybeSingle();
      if (retry.data) {
        const row = retry.data as ImportedBlock;
        await db
          .from('agenda_blocks')
          .update({
            starts_at: interval.start,
            ends_at: interval.end,
            reason,
            resource_id: resourceId,
            google_calendar_id: connection.calendar_id,
          })
          .eq('account_id', accountId)
          .eq('id', row.id);
        blockMap.set(event.id, { ...row, starts_at: interval.start, ends_at: interval.end, reason, resource_id: resourceId });
        return 'updated';
      }
    }
    throw new Error(`No se pudo importar el evento de Google: ${error.message}`);
  }
  if (data) {
    blockMap.set(event.id, data as ImportedBlock);
  }
  return 'inserted';
}

async function deleteImportedBlock(
  db: SupabaseClient,
  accountId: string,
  blockMap: Map<string, ImportedBlock>,
  eventId: string
): Promise<boolean> {
  const existing = blockMap.get(eventId);
  if (!existing) return false;
  const { error } = await db
    .from('agenda_blocks')
    .delete()
    .eq('account_id', accountId)
    .eq('id', existing.id);
  if (error) throw new Error(`No se pudo borrar el bloqueo de Google: ${error.message}`);
  blockMap.delete(eventId);
  return true;
}

interface PullResult {
  events: number;
  fullSync: boolean;
  blocksUpserted: number;
  blocksDeleted: number;
  appointmentsUpdated: number;
  errors: string[];
}

async function pullGoogleCalendarChanges(
  db: SupabaseClient,
  connection: GoogleCalendarConnectionRow
): Promise<PullResult> {
  const accessToken = await getGoogleAccessTokenForConnection(db, connection);
  const now = Date.now();
  const windowStart = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const windowEnd = new Date(
    now + IMPORT_WINDOW_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  let fullSync = !connection.sync_token;
  let result: { events: GoogleCalendarEvent[]; nextSyncToken: string | null };
  if (fullSync) {
    result = await listGoogleCalendarEvents(accessToken, connection.calendar_id, {
      timeMin: windowStart,
      timeMax: windowEnd,
    });
  } else {
    try {
      result = await listGoogleCalendarEvents(accessToken, connection.calendar_id, {
        syncToken: connection.sync_token,
      });
    } catch (error) {
      if (error instanceof GoogleApiError && error.status === 410) {
        await db
          .from('google_calendar_connections')
          .update({ sync_token: null })
          .eq('account_id', connection.account_id);
        fullSync = true;
        result = await listGoogleCalendarEvents(accessToken, connection.calendar_id, {
          timeMin: windowStart,
          timeMax: windowEnd,
        });
      } else {
        throw error;
      }
    }
  }

  if (fullSync) await clearImportedBlocks(db, connection.account_id);

  // Google can return both the cancelled tombstone of a deleted event
  // and a newly re-created event with the same id. Keep the live one;
  // otherwise a tombstone would cancel an appointment that still exists.
  const eventsById = new Map<string, GoogleCalendarEvent>();
  for (const event of result.events) {
    if (!event?.id) continue;
    const existing = eventsById.get(event.id);
    if (!existing || (existing.status === 'cancelled' && event.status !== 'cancelled')) {
      eventsById.set(event.id, event);
    }
  }
  const eventsToProcess = [...eventsById.values()];

  const appointmentByEventId = await loadAppointmentEventMap(
    db,
    connection.account_id,
    windowStart,
    windowEnd
  );
  const blockMap = fullSync
    ? new Map<string, ImportedBlock>()
    : await loadImportedBlocks(db, connection.account_id);
  const resource = await defaultResource(db, connection.account_id);

  let blocksUpserted = 0;
  let blocksDeleted = 0;
  let appointmentsUpdated = 0;
  const errors: string[] = [];

  for (const event of eventsToProcess) {
    if (!event?.id) continue;
    const appointment = appointmentByEventId.get(event.id);
    try {
      if (appointment) {
        if (await deleteImportedBlock(db, connection.account_id, blockMap, event.id)) {
          blocksDeleted++;
        }
        if (appointment.google_sync_pending) continue;

        if (event.status === 'cancelled') {
          if (isActiveAppointmentStatus(appointment.status)) {
            const { error } = await db
              .from('appointments')
              .update({ status: 'cancelled', google_sync_pending: false })
              .eq('account_id', connection.account_id)
              .eq('id', appointment.id);
            if (error) throw new Error(error.message);
            appointmentsUpdated++;
          }
          continue;
        }

        if (!isActiveAppointmentStatus(appointment.status)) continue;
        const interval = eventInterval(
          event,
          (await loadResource(db, connection.account_id, appointment.resource_id))
            ?.timezone ?? DEFAULT_TIMEZONE
        );
        // All-day conversion would turn a timed appointment into a
        // 24-hour block; leave the CRM appointment untouched in that case.
        if (!interval || interval.allDay) continue;

        if (
          interval.start !== new Date(appointment.starts_at).toISOString() ||
          interval.end !== new Date(appointment.ends_at).toISOString() ||
          !appointment.google_event_id
        ) {
          const { error } = await db
            .from('appointments')
            .update({
              starts_at: interval.start,
              ends_at: interval.end,
              google_event_id: appointment.google_event_id ?? event.id,
            })
            .eq('account_id', connection.account_id)
            .eq('id', appointment.id);
          if (error) throw new Error(error.message);
          appointmentsUpdated++;
        }
        continue;
      }

      if (event.status === 'cancelled') {
        if (await deleteImportedBlock(db, connection.account_id, blockMap, event.id)) {
          blocksDeleted++;
        }
        continue;
      }
      if (event.transparency === 'transparent') {
        if (await deleteImportedBlock(db, connection.account_id, blockMap, event.id)) {
          blocksDeleted++;
        }
        continue;
      }
      if (event.eventType === 'workingLocation') {
        if (await deleteImportedBlock(db, connection.account_id, blockMap, event.id)) {
          blocksDeleted++;
        }
        continue;
      }
      if (!resource) continue;
      const interval = eventInterval(event, resource.timezone);
      if (!interval) {
        if (await deleteImportedBlock(db, connection.account_id, blockMap, event.id)) {
          blocksDeleted++;
        }
        continue;
      }
      if (Date.parse(interval.end) <= Date.parse(windowStart) || Date.parse(interval.start) >= Date.parse(windowEnd)) {
        if (await deleteImportedBlock(db, connection.account_id, blockMap, event.id)) {
          blocksDeleted++;
        }
        continue;
      }
      const outcome = await upsertImportedBlock(
        db,
        connection.account_id,
        connection,
        resource.id,
        blockMap,
        event,
        interval
      );
      if (outcome !== 'unchanged') blocksUpserted++;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Error procesando un evento de Google';
      errors.push(`${event.id}: ${message.slice(0, 160)}`);
      console.error('[google-sync] evento falló:', message);
    }
  }

  const patch: Record<string, unknown> = {
    last_sync_at: new Date().toISOString(),
    last_error: errors.length > 0 ? `${errors.length} evento(s) con error` : null,
  };
  if (result.nextSyncToken) patch.sync_token = result.nextSyncToken;
  const { error: updateError } = await db
    .from('google_calendar_connections')
    .update(patch)
    .eq('account_id', connection.account_id);
  if (updateError) {
    throw new Error(`No se pudo guardar el sync token de Google: ${updateError.message}`);
  }

  return {
    events: eventsToProcess.length,
    fullSync,
    blocksUpserted,
    blocksDeleted,
    appointmentsUpdated,
    errors,
  };
}

async function backfillFutureAppointments(
  db: SupabaseClient,
  accountId: string
): Promise<number> {
  const fromIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const toIso = new Date(
    Date.now() + BACKFILL_WINDOW_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
  const { data, error } = await db
    .from('appointments')
    .select('id')
    .eq('account_id', accountId)
    .in('status', ['scheduled', 'rescheduled'])
    .gte('starts_at', fromIso)
    .lte('starts_at', toIso)
    .order('starts_at', { ascending: true })
    .limit(200);
  if (error) {
    throw new Error(`No se pudieron leer las citas para la copia inicial: ${error.message}`);
  }
  let pushed = 0;
  for (const row of (data ?? []) as { id: string }[]) {
    const outcome = await syncAppointmentToGoogle(accountId, row.id);
    if (outcome !== 'failed' && outcome !== 'skipped') pushed++;
  }
  return pushed;
}

async function recordSyncFailure(
  db: SupabaseClient,
  accountId: string,
  error: unknown
): Promise<void> {
  const message = error instanceof Error ? error.message : 'Google Calendar sync failed';
  await db
    .from('google_calendar_connections')
    .update({ last_error: message.slice(0, 300) })
    .eq('account_id', accountId);
}

export async function syncGoogleAccount(
  accountId: string
): Promise<GoogleSyncSummary> {
  const summary: GoogleSyncSummary = {
    skipped: false,
    pushed: 0,
    pulled: 0,
    fullSync: false,
    blocksUpserted: 0,
    blocksDeleted: 0,
    appointmentsUpdated: 0,
    errors: [],
  };
  if (!isGoogleOAuthConfigured()) {
    return { ...summary, skipped: true, reason: 'not_configured' };
  }
  const db = supabaseAdmin();
  let connection = await getActiveGoogleConnection(db, accountId);
  if (!connection) {
    return { ...summary, skipped: true, reason: 'not_connected' };
  }

  try {
    const { data: pendingRows, error: pendingError } = await db
      .from('appointments')
      .select('id')
      .eq('account_id', accountId)
      .eq('google_sync_pending', true)
      .limit(200);
    if (pendingError) {
      throw new Error(`No se pudieron leer las citas pendientes de Google: ${pendingError.message}`);
    }
    for (const row of (pendingRows ?? []) as { id: string }[]) {
      const outcome = await syncAppointmentToGoogle(accountId, row.id);
      if (outcome !== 'failed' && outcome !== 'skipped') summary.pushed++;
    }

    if (!connection.sync_token) {
      summary.pushed += await backfillFutureAppointments(db, accountId);
    }

    connection = await getActiveGoogleConnection(db, accountId);
    if (!connection) {
      return { ...summary, skipped: true, reason: 'not_connected' };
    }
    const pull = await pullGoogleCalendarChanges(db, connection);
    summary.pulled = pull.events;
    summary.fullSync = pull.fullSync;
    summary.blocksUpserted = pull.blocksUpserted;
    summary.blocksDeleted = pull.blocksDeleted;
    summary.appointmentsUpdated = pull.appointmentsUpdated;
    summary.errors = pull.errors;
    return summary;
  } catch (error) {
    await recordSyncFailure(db, accountId, error);
    throw error;
  }
}

export interface GoogleCalendarSwitchResult {
  switched: boolean;
  calendar_id: string;
  calendar_summary: string | null;
  moved: number;
  old_events_deleted: number;
  errors: string[];
  captured?: number;
  reset_ok?: boolean;
  sync?: {
    skipped: boolean;
    reason: string | null;
    pushed: number;
    pulled: number;
    fullSync: boolean;
    blocksUpserted: number;
    blocksDeleted: number;
    appointmentsUpdated: number;
    errors: string[];
  } | null;
}

/**
 * Moves the connection to another writable Google calendar.
 *
 * Active future appointments are re-created in the new calendar and the
 * previous copies are deleted only after the new copy exists. Imported
 * busy blocks belong to the old calendar and are removed; the full sync
 * then imports the new calendar's external events.
 */
export async function switchGoogleCalendar(
  accountId: string,
  requestedCalendarId: string
): Promise<GoogleCalendarSwitchResult> {
  if (!isGoogleOAuthConfigured()) {
    throw new GoogleCalendarSwitchError(
      'Google Calendar OAuth no está configurado en el servidor.',
      503
    );
  }
  const requested = requestedCalendarId.trim();
  if (!requested) {
    throw new GoogleCalendarSwitchError('Falta el calendario de destino.', 400);
  }

  const db = supabaseAdmin();
  const connection = await getActiveGoogleConnection(db, accountId);
  if (!connection) {
    throw new GoogleCalendarSwitchError('Google Calendar no está conectado.', 409);
  }
  const token = await getGoogleAccessTokenForConnection(db, connection);
  const calendars = await listGoogleCalendars(token);
  const chosen =
    calendars.find((calendar) => calendar.id === requested) ||
    (requested === 'primary'
      ? calendars.find((calendar) => calendar.primary)
      : undefined);
  if (!chosen) {
    throw new GoogleCalendarSwitchError(
      'El calendario no existe o no tienes permiso de escritura.',
      400
    );
  }
  if (chosen.accessRole && !['owner', 'writer'].includes(chosen.accessRole)) {
    throw new GoogleCalendarSwitchError('El calendario seleccionado es de solo lectura.', 400);
  }
  const chosenSummary = chosen.summary ?? chosen.id;

  if (
    connection.calendar_id === chosen.id ||
    (connection.calendar_id === 'primary' && chosen.primary)
  ) {
    if (connection.calendar_id !== chosen.id) {
      const { error } = await db
        .from('google_calendar_connections')
        .update({ calendar_id: chosen.id, calendar_summary: chosenSummary })
        .eq('account_id', accountId);
      if (error) {
        throw new GoogleCalendarSwitchError(
          `No se pudo actualizar el calendario: ${error.message}`,
          500
        );
      }
    }
    return {
      switched: false,
      calendar_id: chosen.id,
      calendar_summary: chosenSummary,
      moved: 0,
      old_events_deleted: 0,
      errors: [],
    };
  }

  const oldCalendarId = connection.calendar_id;
  const fromIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { data: capturedRows, error: captureError } = await db
    .from('appointments')
    .select('id, google_event_id')
    .eq('account_id', accountId)
    .not('google_event_id', 'is', null)
    .in('status', ['scheduled', 'rescheduled'])
    .gte('starts_at', fromIso);
  if (captureError) {
    throw new GoogleCalendarSwitchError(
      `No se pudieron leer las citas a migrar: ${captureError.message}`,
      500
    );
  }
  const toMigrate = (capturedRows ?? []) as { id: string; google_event_id: string }[];
  const migrations = toMigrate.map((row) => ({
    id: row.id,
    old_event_id: row.google_event_id,
    new_event_id: freshGoogleEventIdForAppointment(row.id),
  }));

  const { error: connectionError } = await db
    .from('google_calendar_connections')
    .update({
      calendar_id: chosen.id,
      calendar_summary: chosenSummary,
      sync_token: null,
      last_sync_at: null,
      last_error: null,
    })
    .eq('account_id', accountId);
  if (connectionError) {
    throw new GoogleCalendarSwitchError(
      `No se pudo cambiar el calendario: ${connectionError.message}`,
      500
    );
  }

  const errors: string[] = [];
  try {
    await clearImportedBlocks(db, accountId);
  } catch (error) {
    errors.push(
      error instanceof Error
        ? error.message
        : 'No se pudieron limpiar los bloqueos importados.'
    );
  }

  let resetOk = true;
  for (const migration of migrations) {
    const { error: resetError } = await db
      .from('appointments')
      .update({
        google_event_id: migration.new_event_id,
        google_sync_pending: true,
      })
      .eq('account_id', accountId)
      .eq('id', migration.id);
    if (resetError) {
      resetOk = false;
      errors.push(
        `No se pudo preparar la cita ${migration.id} para migrar: ${resetError.message}`
      );
    }
  }

  let syncSummary: GoogleSyncSummary | null = null;
  try {
    syncSummary = await syncGoogleAccount(accountId);
  } catch (error) {
    errors.push(
      error instanceof Error
        ? error.message
        : 'No se pudo sincronizar el nuevo calendario.'
    );
  }

  let moved = 0;
  let oldEventsDeleted = 0;
  if (migrations.length > 0 && resetOk) {
    const { data: currentRows, error: currentError } = await db
      .from('appointments')
      .select('id, google_event_id, google_sync_pending')
      .eq('account_id', accountId)
      .in('id', migrations.map((row) => row.id));
    if (currentError) {
      errors.push(
        `No se pudo verificar la migración de las citas: ${currentError.message}`
      );
    } else {
      const currentById = new Map(
        (
          (currentRows ?? []) as {
            id: string;
            google_event_id: string | null;
            google_sync_pending: boolean;
          }[]
        ).map((row) => [row.id, row])
      );
      for (const migration of migrations) {
        const current = currentById.get(migration.id);
        if (
          !current?.google_event_id ||
          current.google_sync_pending ||
          current.google_event_id !== migration.new_event_id
        ) {
          continue;
        }
        moved++;
        try {
          await deleteGoogleCalendarEvent(
            token,
            oldCalendarId,
            migration.old_event_id
          );
          oldEventsDeleted++;
        } catch (error) {
          errors.push(
            `No se pudo borrar el evento anterior de la cita ${migration.id}: ${
              error instanceof Error ? error.message : 'error desconocido'
            }`
          );
        }
      }
    }
  }

  return {
    switched: true,
    calendar_id: chosen.id,
    calendar_summary: chosenSummary,
    moved,
    old_events_deleted: oldEventsDeleted,
    errors,
    captured: migrations.length,
    reset_ok: resetOk,
    sync: syncSummary
      ? {
          skipped: syncSummary.skipped,
          reason: syncSummary.reason ?? null,
          pushed: syncSummary.pushed,
          pulled: syncSummary.pulled,
          fullSync: syncSummary.fullSync,
          blocksUpserted: syncSummary.blocksUpserted,
          blocksDeleted: syncSummary.blocksDeleted,
          appointmentsUpdated: syncSummary.appointmentsUpdated,
          errors: syncSummary.errors,
        }
      : null,
  };
}


