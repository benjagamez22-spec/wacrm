// ============================================================
// Google Calendar OAuth 2.0 — per-account connection.
//
// The OAuth client (client_id/client_secret) is application-wide and
// lives in env vars. Each wacrm account connects its own Google account;
// the refresh token is stored encrypted in google_calendar_connections.
//
// The connect state is a signed payload bound to the initiating
// account/user and to a nonce stored in an HttpOnly cookie. The
// callback checks all three before exchanging the code.
// ============================================================

import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

import { decrypt, encrypt } from '@/lib/whatsapp/encryption';

import { getGooglePrimaryCalendar } from './api';

export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const STATE_TTL_MS = 10 * 60 * 1000;
export const GOOGLE_OAUTH_STATE_COOKIE = 'gcal_oauth_state';
export const GOOGLE_OAUTH_STATE_PATH = '/api/integrations/google-calendar';

export class GoogleAuthError extends Error {
  readonly status: number | null;
  readonly permanent: boolean;

  constructor(
    message: string,
    options: { status?: number | null; permanent?: boolean } = {}
  ) {
    super(message);
    this.name = 'GoogleAuthError';
    this.status = options.status ?? null;
    this.permanent = options.permanent ?? false;
  }
}

export class GoogleNotConnectedError extends Error {
  constructor(message = 'Google Calendar is not connected for this account.') {
    super(message);
    this.name = 'GoogleNotConnectedError';
  }
}

export interface GoogleCalendarConnectionRow {
  id: string;
  account_id: string;
  google_email: string | null;
  calendar_id: string;
  calendar_summary: string | null;
  credentials_encrypted: string;
  scope: string | null;
  sync_token: string | null;
  is_active: boolean;
  last_sync_at: string | null;
  last_error: string | null;
  connected_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface GoogleTokenResponse {
  access_token: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
}

export interface GoogleCredentials {
  access_token: string;
  refresh_token: string | null;
  expires_at: string;
  scope?: string;
}

export interface GoogleOAuthStatePayload {
  v: 1;
  accountId: string;
  userId: string;
  nonce: string;
  redirectUri: string;
  exp: number;
}

// ------------------------------------------------------------
// Config and URLs
// ------------------------------------------------------------

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export function getGoogleOAuthClient(): { clientId: string; clientSecret: string } {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not configured.');
  }
  return { clientId, clientSecret };
}

export function getSiteBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (process.env.NODE_ENV !== 'production') return 'http://localhost:3000';
  throw new Error('NEXT_PUBLIC_SITE_URL is not configured.');
}

export function getGoogleOAuthRedirectUri(): string {
  const override = process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim();
  if (override) return override;
  return `${getSiteBaseUrl()}/api/integrations/google-calendar/callback`;
}

export function getGoogleOAuthConfig(): {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} {
  return { ...getGoogleOAuthClient(), redirectUri: getGoogleOAuthRedirectUri() };
}

function stateSigningKey(): Buffer {
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret) throw new Error('ENCRYPTION_KEY is not configured.');
  return crypto.createHash('sha256').update(`google-oauth-state:${secret}`).digest();
}

export function createGoogleOAuthState(
  accountId: string,
  userId: string,
  redirectUri: string
): { state: string; nonce: string } {
  const nonce = crypto.randomBytes(24).toString('base64url');
  const payload: GoogleOAuthStatePayload = {
    v: 1,
    accountId,
    userId,
    nonce,
    redirectUri,
    exp: Date.now() + STATE_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', stateSigningKey())
    .update(body)
    .digest('base64url');
  return { state: `${body}.${signature}`, nonce };
}

export function verifyGoogleOAuthState(
  state: string | null | undefined
): GoogleOAuthStatePayload | null {
  if (!state) return null;
  const parts = state.split('.');
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  const expected = crypto
    .createHmac('sha256', stateSigningKey())
    .update(body)
    .digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as GoogleOAuthStatePayload;
    if (
      payload.v !== 1 ||
      typeof payload.accountId !== 'string' ||
      typeof payload.userId !== 'string' ||
      typeof payload.nonce !== 'string' ||
      typeof payload.redirectUri !== 'string' ||
      typeof payload.exp !== 'number' ||
      Date.now() > payload.exp
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function buildGoogleAuthUrl(state: string, redirectUri?: string): string {
  const { clientId } = getGoogleOAuthClient();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri ?? getGoogleOAuthRedirectUri(),
    response_type: 'code',
    scope: GOOGLE_CALENDAR_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

// ------------------------------------------------------------
// Token exchange / refresh
// ------------------------------------------------------------

async function googleTokenRequest(
  body: Record<string, string>
): Promise<GoogleTokenResponse> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // non-JSON error body; keep the status and empty data
  }
  if (!res.ok) {
    const err = typeof data.error === 'string' ? data.error : String(res.status);
    const description =
      typeof data.error_description === 'string' ? data.error_description : '';
    throw new GoogleAuthError(
      `Google OAuth: ${err}${description ? ` - ${description}` : ''}`,
      {
        status: res.status,
        permanent: res.status === 400 || res.status === 401,
      }
    );
  }
  if (typeof data.access_token !== 'string' || !data.access_token) {
    throw new GoogleAuthError('Google OAuth did not return an access_token.');
  }
  return data as unknown as GoogleTokenResponse;
}

export async function exchangeGoogleCode(
  code: string,
  redirectUri: string
): Promise<GoogleTokenResponse> {
  const { clientId, clientSecret } = getGoogleOAuthClient();
  return googleTokenRequest({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
}

export async function refreshGoogleAccessToken(
  refreshToken: string
): Promise<GoogleTokenResponse> {
  const { clientId, clientSecret } = getGoogleOAuthClient();
  return googleTokenRequest({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
  });
}

// ------------------------------------------------------------
// Credential storage
// ------------------------------------------------------------

function buildCredentials(
  tokens: GoogleTokenResponse,
  previousRefreshToken: string | null
): GoogleCredentials {
  const refreshToken = tokens.refresh_token ?? previousRefreshToken;
  if (!refreshToken) {
    throw new GoogleAuthError(
      'Google did not return a refresh token. Reconnect and accept offline access.',
      { permanent: true }
    );
  }
  const expiresInSeconds = tokens.expires_in ?? 3600;
  return {
    access_token: tokens.access_token,
    refresh_token: refreshToken,
    expires_at: new Date(
      Date.now() + Math.max(0, expiresInSeconds - 60) * 1000
    ).toISOString(),
    scope: tokens.scope ?? GOOGLE_CALENDAR_SCOPE,
  };
}

function encryptCredentials(credentials: GoogleCredentials): string {
  return encrypt(JSON.stringify(credentials));
}

function decryptCredentials(encrypted: string): GoogleCredentials {
  try {
    const parsed = JSON.parse(decrypt(encrypted)) as Partial<GoogleCredentials>;
    if (typeof parsed.access_token !== 'string' || !parsed.access_token) {
      throw new Error('missing access_token');
    }
    if (
      parsed.refresh_token !== null &&
      parsed.refresh_token !== undefined &&
      typeof parsed.refresh_token !== 'string'
    ) {
      throw new Error('invalid refresh_token');
    }
    if (typeof parsed.expires_at !== 'string') {
      throw new Error('missing expires_at');
    }
    return {
      access_token: parsed.access_token,
      refresh_token: parsed.refresh_token ?? null,
      expires_at: parsed.expires_at,
      scope: typeof parsed.scope === 'string' ? parsed.scope : undefined,
    };
  } catch {
    throw new GoogleAuthError(
      'Stored Google Calendar credentials cannot be decrypted. Reconnect the account.',
      { permanent: true }
    );
  }
}

async function markConnectionAuthError(
  db: SupabaseClient,
  accountId: string,
  error: unknown,
  inactive: boolean
): Promise<void> {
  const message = error instanceof Error ? error.message : 'Google authentication failed';
  await db
    .from('google_calendar_connections')
    .update({
      is_active: inactive ? false : undefined,
      last_error: message.slice(0, 300),
    })
    .eq('account_id', accountId);
}

export async function getGoogleConnection(
  db: SupabaseClient,
  accountId: string
): Promise<GoogleCalendarConnectionRow | null> {
  const { data, error } = await db
    .from('google_calendar_connections')
    .select('*')
    .eq('account_id', accountId)
    .maybeSingle();
  if (error) {
    throw new Error(`No se pudo leer google_calendar_connections: ${error.message}`);
  }
  return (data as GoogleCalendarConnectionRow | null) ?? null;
}

export async function getActiveGoogleConnection(
  db: SupabaseClient,
  accountId: string
): Promise<GoogleCalendarConnectionRow | null> {
  const row = await getGoogleConnection(db, accountId);
  return row && row.is_active ? row : null;
}

export async function listActiveGoogleConnectionAccounts(
  db: SupabaseClient
): Promise<string[]> {
  const { data, error } = await db
    .from('google_calendar_connections')
    .select('account_id')
    .eq('is_active', true)
    .order('updated_at', { ascending: true })
    .limit(100);
  if (error) throw new Error(`No se pudo listar Google Calendar: ${error.message}`);
  return ((data ?? []) as { account_id: string }[]).map((r) => r.account_id);
}

export async function saveGoogleConnection(
  db: SupabaseClient,
  accountId: string,
  userId: string,
  tokens: GoogleTokenResponse
): Promise<GoogleCalendarConnectionRow> {
  const existing = await getGoogleConnection(db, accountId);
  let previousRefreshToken: string | null = null;
  if (existing) {
    try {
      previousRefreshToken = decryptCredentials(existing.credentials_encrypted).refresh_token;
    } catch {
      previousRefreshToken = null;
    }
  }

  const credentials = buildCredentials(tokens, previousRefreshToken);
  const calendar = await getGooglePrimaryCalendar(credentials.access_token);
  const email =
    typeof calendar.id === 'string' && calendar.id.includes('@')
      ? calendar.id
      : existing?.google_email ?? null;

  const { data, error } = await db
    .from('google_calendar_connections')
    .upsert(
      {
        account_id: accountId,
        google_email: email,
        calendar_id: calendar.id || 'primary',
        calendar_summary: calendar.summary ?? 'Google Calendar',
        credentials_encrypted: encryptCredentials(credentials),
        scope: credentials.scope ?? GOOGLE_CALENDAR_SCOPE,
        sync_token: null,
        is_active: true,
        last_sync_at: null,
        last_error: null,
        connected_by: userId,
      },
      { onConflict: 'account_id' }
    )
    .select('*')
    .single();
  if (error || !data) {
    throw new Error(`No se pudo guardar la conexión de Google Calendar: ${error?.message ?? 'sin detalle'}`);
  }

  // A reconnect may point to a different Google account/calendar. Imported
  // blocks belong to the previous connection and must not linger.
  await db
    .from('agenda_blocks')
    .delete()
    .eq('account_id', accountId)
    .not('google_event_id', 'is', null);

  return data as GoogleCalendarConnectionRow;
}

export async function disconnectGoogleConnection(
  db: SupabaseClient,
  accountId: string
): Promise<void> {
  await db
    .from('agenda_blocks')
    .delete()
    .eq('account_id', accountId)
    .not('google_event_id', 'is', null);
  const { error } = await db
    .from('google_calendar_connections')
    .delete()
    .eq('account_id', accountId);
  if (error) {
    throw new Error(`No se pudo desconectar Google Calendar: ${error.message}`);
  }
}

export async function getGoogleAccessTokenForConnection(
  db: SupabaseClient,
  connection: GoogleCalendarConnectionRow
): Promise<string> {
  const credentials = decryptCredentials(connection.credentials_encrypted);
  const expiresAt = Date.parse(credentials.expires_at);
  if (Number.isFinite(expiresAt) && expiresAt > Date.now() + 60_000) {
    return credentials.access_token;
  }
  if (!credentials.refresh_token) {
    await markConnectionAuthError(
      db,
      connection.account_id,
      new GoogleAuthError('Google did not return a refresh token.', { permanent: true }),
      true
    );
    throw new GoogleAuthError(
      'Google did not return a refresh token. Reconnect the account.',
      { permanent: true }
    );
  }

  let refreshed: GoogleTokenResponse;
  try {
    refreshed = await refreshGoogleAccessToken(credentials.refresh_token);
  } catch (error) {
    const permanent = error instanceof GoogleAuthError && error.permanent;
    await markConnectionAuthError(db, connection.account_id, error, permanent);
    throw error;
  }

  const next = buildCredentials(refreshed, credentials.refresh_token);
  const { error } = await db
    .from('google_calendar_connections')
    .update({
      credentials_encrypted: encryptCredentials(next),
      scope: next.scope ?? connection.scope,
      is_active: true,
      last_error: null,
    })
    .eq('account_id', connection.account_id);
  if (error) {
    throw new Error(`No se pudo guardar el token renovado de Google: ${error.message}`);
  }
  return next.access_token;
}

export interface GoogleCalendarStatus {
  configured: boolean;
  connected: boolean;
  google_email: string | null;
  calendar_id: string | null;
  calendar_summary: string | null;
  last_sync_at: string | null;
  last_error: string | null;
}

export async function getGoogleCalendarStatus(
  db: SupabaseClient,
  accountId: string
): Promise<GoogleCalendarStatus> {
  const row = await getGoogleConnection(db, accountId);
  let configured = isGoogleOAuthConfigured();
  if (configured) {
    try {
      getGoogleOAuthConfig();
    } catch {
      configured = false;
    }
  }
  return {
    configured,
    connected: Boolean(row?.is_active),
    google_email: row?.google_email ?? null,
    calendar_id: row?.calendar_id ?? null,
    calendar_summary: row?.calendar_summary ?? null,
    last_sync_at: row?.last_sync_at ?? null,
    last_error: row?.last_error ?? null,
  };
}
