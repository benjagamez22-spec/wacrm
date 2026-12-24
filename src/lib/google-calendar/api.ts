// ============================================================
// Minimal Google Calendar v3 REST client (fetch-based, no SDK).
//
// Only the endpoints needed by the agenda integration:
//   - calendars/primary (account identity + timezone)
//   - events.list / events.insert / events.patch / events.delete
//
// Errors are typed so callers can distinguish an expired sync token,
// a deleted event and a hard API failure.
// ============================================================

export const GOOGLE_CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';

export interface GoogleCalendarEventDateTime {
  dateTime?: string;
  date?: string;
  timeZone?: string;
}

export interface GoogleCalendarEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  transparency?: string;
  updated?: string;
  eventType?: string;
  recurringEventId?: string;
  start?: GoogleCalendarEventDateTime;
  end?: GoogleCalendarEventDateTime;
  [key: string]: unknown;
}

export interface GoogleCalendarInfo {
  id: string;
  summary?: string;
  timeZone?: string;
}

export interface GoogleCalendarListEntry {
  id: string;
  summary?: string;
  primary?: boolean;
  accessRole?: string;
  timeZone?: string;
  backgroundColor?: string;
  hidden?: boolean;
}

export interface GoogleEventInput {
  summary: string;
  description?: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
}

export class GoogleApiError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, message: string, body = '') {
    super(message);
    this.name = 'GoogleApiError';
    this.status = status;
    this.body = body;
  }
}

type QueryParams = Record<string, string | undefined | null>;

async function googleFetch<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {},
  params: QueryParams = {}
): Promise<T> {
  const url = new URL(`${GOOGLE_CALENDAR_API_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, value);
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let body = '';
    try {
      body = await res.text();
    } catch {
      // ignore body read errors
    }
    throw new GoogleApiError(
      res.status,
      `Google Calendar respondió ${res.status}${body ? `: ${body.slice(0, 240)}` : ''}`,
      body
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function calendarPath(calendarId: string, suffix: string): string {
  return `/calendars/${encodeURIComponent(calendarId)}${suffix}`;
}

export async function getGooglePrimaryCalendar(
  accessToken: string
): Promise<GoogleCalendarInfo> {
  return googleFetch<GoogleCalendarInfo>(accessToken, '/calendars/primary');
}

/**
 * Lists the calendars the connected user can write to. The primary
 * calendar is returned first so the selector opens on a familiar value.
 */
export async function listGoogleCalendars(
  accessToken: string
): Promise<GoogleCalendarListEntry[]> {
  const entries: GoogleCalendarListEntry[] = [];
  let pageToken: string | undefined;
  do {
    const page = await googleFetch<{
      items?: GoogleCalendarListEntry[];
      nextPageToken?: string;
    }>(
      accessToken,
      '/users/me/calendarList',
      {},
      {
        minAccessRole: 'writer',
        maxResults: '250',
        pageToken,
      }
    );
    entries.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);

  return entries.sort((a, b) => {
    const primaryDiff = Number(Boolean(b.primary)) - Number(Boolean(a.primary));
    if (primaryDiff !== 0) return primaryDiff;
    return (a.summary ?? a.id).localeCompare(b.summary ?? b.id);
  });
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  event: GoogleEventInput,
  eventId?: string
): Promise<GoogleCalendarEvent> {
  return googleFetch<GoogleCalendarEvent>(
    accessToken,
    calendarPath(calendarId, '/events'),
    {
      method: 'POST',
      body: JSON.stringify(eventId ? { ...event, id: eventId } : event),
    },
    { sendUpdates: 'none' }
  );
}

export async function updateGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
  event: GoogleEventInput
): Promise<GoogleCalendarEvent> {
  return googleFetch<GoogleCalendarEvent>(
    accessToken,
    calendarPath(calendarId, `/events/${encodeURIComponent(eventId)}`),
    { method: 'PATCH', body: JSON.stringify(event) },
    { sendUpdates: 'none' }
  );
}

export async function deleteGoogleCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string
): Promise<boolean> {
  try {
    await googleFetch<void>(
      accessToken,
      calendarPath(calendarId, `/events/${encodeURIComponent(eventId)}`),
      { method: 'DELETE' },
      { sendUpdates: 'none' }
    );
    return true;
  } catch (error) {
    if (error instanceof GoogleApiError && (error.status === 404 || error.status === 410)) {
      return true;
    }
    throw error;
  }
}

export interface GoogleEventListOptions {
  syncToken?: string | null;
  timeMin?: string;
  timeMax?: string;
  maxResults?: number;
}

export interface GoogleEventListResult {
  events: GoogleCalendarEvent[];
  nextSyncToken: string | null;
}

/**
 * Lists events, following nextPageToken. A full sync supplies timeMin and
 * timeMax (and expands recurring instances); an incremental sync must only
 * send syncToken plus the pagination/showDeleted parameters.
 */
export async function listGoogleCalendarEvents(
  accessToken: string,
  calendarId: string,
  options: GoogleEventListOptions
): Promise<GoogleEventListResult> {
  const events: GoogleCalendarEvent[] = [];
  let pageToken: string | undefined;
  let nextSyncToken: string | null = null;

  do {
    const params: QueryParams = {
      showDeleted: 'true',
      maxResults: String(options.maxResults ?? 2500),
      ...(pageToken ? { pageToken } : {}),
    };
    if (options.syncToken) {
      params.syncToken = options.syncToken;
    } else {
      params.timeMin = options.timeMin;
      params.timeMax = options.timeMax;
      params.singleEvents = 'true';
      // Do NOT set orderBy here: Google omits nextSyncToken when orderBy
      // is combined with a full events.list request.
    }

    const page = await googleFetch<{
      items?: GoogleCalendarEvent[];
      nextPageToken?: string;
      nextSyncToken?: string;
    }>(accessToken, calendarPath(calendarId, '/events'), {}, params);

    events.push(...(page.items ?? []));
    if (page.nextSyncToken) nextSyncToken = page.nextSyncToken;
    pageToken = page.nextPageToken;
  } while (pageToken);

  return { events, nextSyncToken };
}
