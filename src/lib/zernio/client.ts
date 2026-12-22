/**
 * Cliente de Zernio — la única puerta hacia la capa de comunicaciones.
 *
 * Zernio es una API unificada: una cuenta y una llave entregan los mensajes de
 * todas las plataformas conectadas por el mismo webhook, y se responde por el
 * mismo endpoint de conversaciones. Lo que distingue el canal es
 * `message.platform`; lo que enruta a la cuenta de wacrm es `account.profileId`.
 *
 * Este módulo resuelve CÓMO se habla con Zernio. Qué se hace con lo que llega
 * (resolver contacto, conversación, descargar adjuntos) vive en `ingest.ts`.
 *
 * Decisiones que no son obvias y están aquí a propósito:
 *
 *  - La firma se valida contra el cuerpo CRUDO. Si se parsea y se vuelve a
 *    serializar antes de comprobar, la firma falla aunque el contenido sea
 *    idéntico. Por eso `isValidZernioSignature` recibe un string.
 *
 *  - `sentAt` es la hora del mensaje, no la de llegada, y es lo que abre o
 *    cierra la ventana de 24 h. Sellar con la hora de ingesta haría que una
 *    reentrega tardía —Zernio reintenta con backoff de hasta 24 h y su panel
 *    permite reenviar a mano— pareciera un mensaje recién llegado: el CRM
 *    ofrecería escribir libre por una ventana ya cerrada, la plataforma
 *    rechazaría el envío y el operador no tendría forma de entender por qué.
 *
 *  - Sin `ZERNIO_API_KEY` el cliente falla explícitamente en vez de intentar
 *    llamadas anónimas. Es preferible un error claro en el arranque a un 401
 *    silencioso en cada mensaje.
 *
 * Referencia de diseño: `src/server/zernio/index.ts` de vocero-crm (MIT).
 */

export const ZERNIO_BASE =
  process.env.ZERNIO_BASE_URL ?? 'https://zernio.com/api/v1';

import crypto from 'node:crypto';

/** Cabeceras con las que Zernio firma sus entregas (la segunda es heredada). */
const SIGNATURE_HEADERS = ['x-zernio-signature', 'x-late-signature'] as const;

/** Tope por defecto. El webhook tiene que responder en <5 s y no puede esperar. */
const DEFAULT_TIMEOUT_MS = 5_000;

export class ZernioError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly path: string;
  /** 5xx, 429 y fallos de red: vale la pena reintentar. 4xx no. */
  readonly retriable: boolean;

  constructor(
    message: string,
    opts: { status: number; code?: string | null; path: string }
  ) {
    super(message);
    this.name = 'ZernioError';
    this.status = opts.status;
    this.code = opts.code ?? null;
    this.path = opts.path;
    this.retriable =
      opts.status === 0 ||
      opts.status === 429 ||
      (opts.status >= 500 && opts.status <= 599);
  }
}

// ------------------------------------------------------------
// Transporte
// ------------------------------------------------------------

export interface ZernioFetchOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Cierra un POST que crea algo: reintentar sin esta cabecera duplica. */
  idempotencyKey?: string;
  timeoutMs?: number;
  /** Solo para pruebas. En producción siempre la del entorno. */
  token?: string;
}

/**
 * Una llamada a la API de Zernio. Lanza `ZernioError` en cualquier no-2xx y en
 * timeout; nunca devuelve `null` para ocultar un fallo.
 */
export async function zernioFetch<T>(
  path: string,
  opts: ZernioFetchOptions = {}
): Promise<T> {
  const token = opts.token ?? process.env.ZERNIO_API_KEY;
  if (!token) {
    throw new ZernioError('Falta ZERNIO_API_KEY', { status: 0, path });
  }

  const url = `${ZERNIO_BASE}${path.startsWith('/') ? path : `/${path}`}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  );

  let response: Response;
  try {
    response = await fetch(url, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch (error) {
    // AbortError o fallo de red: ambos son reintentables.
    throw new ZernioError(
      error instanceof Error ? error.message : 'fallo de red',
      { status: 0, path }
    );
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  const payload = text ? safeJson(text) : null;

  if (!response.ok) {
    const code =
      payload && typeof payload === 'object' && 'code' in payload
        ? String((payload as { code?: unknown }).code)
        : null;
    const detail =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error?: unknown }).error)
        : text.slice(0, 200) || response.statusText;
    throw new ZernioError(`Zernio ${response.status}: ${detail}`, {
      status: response.status,
      code,
      path,
    });
  }

  return payload as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ------------------------------------------------------------
// Firma del webhook
// ------------------------------------------------------------

/** La firma de la entrega, sea la cabecera nueva o la heredada. */
export function zernioSignatureFrom(headers: Headers): string | null {
  for (const name of SIGNATURE_HEADERS) {
    const value = headers.get(name);
    if (value) return value;
  }
  return null;
}

/**
 * HMAC-SHA256 en hex del cuerpo crudo, comparado en tiempo constante.
 *
 * Formato de la firma: a diferencia de Meta, que manda `sha256=<hex>`, Zernio
 * manda el hex pelado. Verificado en vivo con entregas reales.
 *
 * **Falla cerrado.** Sin `ZERNIO_WEBHOOK_SECRET` se rechaza toda entrega, con
 * el mismo criterio que `verifyMetaWebhookSignature` en
 * `src/lib/whatsapp/webhook-signature.ts`: una plantilla pública que falla
 * abierta deja el webhook falsificable por cualquiera que conozca la URL.
 * Vocero hace lo contrario (falla abierto), y es una divergencia deliberada.
 */
export function isValidZernioSignature(
  rawBody: string,
  signature: string | null,
  secret: string | null
): boolean {
  if (!secret) {
    console.error(
      '[zernio] ZERNIO_WEBHOOK_SECRET no está configurado — se rechaza la entrega. ' +
        'Configúralo con el mismo valor que pusiste al crear el webhook en Zernio.'
    );
    return false;
  }
  if (!signature) return false;

  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signature.trim().toLowerCase());
  const b = Buffer.from(expected);
  // Si las longitudes difieren, timingSafeEqual lanza.
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// ------------------------------------------------------------
// Hora del mensaje
// ------------------------------------------------------------

/**
 * `sentAt` del evento como Date. Cae a la hora actual solo si el valor no es
 * parseable, que es lo que había antes y nunca es peor.
 *
 * No usar `new Date()` para sellar un mensaje entrante: ver la nota de la
 * cabecera sobre la ventana de 24 h.
 */
export function zernioSentAt(sentAt: string | undefined | null): Date {
  const ms = sentAt ? Date.parse(sentAt) : Number.NaN;
  return new Date(Number.isFinite(ms) ? ms : Date.now());
}

// ------------------------------------------------------------
// Interruptor de la opción B (decisión D-004)
// ------------------------------------------------------------

/**
 * ¿El WhatsApp se manda por Zernio o por la pila nativa de wacrm?
 *
 * Existe como variable para que el cambio sea reversible sin tocar código:
 * poner esto en `false` devuelve WhatsApp al camino nativo de wacrm, que es la
 * puerta de salida hacia Tech Provider propio.
 *
 * Ojo con el nombre: no empieza por `use` a propósito. Ese prefijo hace que el
 * linter lo trate como un hook de React y rechace llamarlo desde una función
 * async.
 */
export function zernioHandlesWhatsApp(): boolean {
  return (process.env.USE_ZERNIO_FOR_WHATSAPP ?? 'true') !== 'false';
}

// ------------------------------------------------------------
// Tipos de los payloads verificados en vivo
// ------------------------------------------------------------

/** Lo que Zernio identifica como plataforma de mensajes. */
export type ZernioPlatform =
  | 'whatsapp'
  | 'instagram'
  | 'facebook'
  | 'tiktok'
  | 'telegram'
  | 'twitter'
  | 'reddit'
  | 'bluesky'
  | 'slack'
  | 'imessage'
  | 'sms'
  | 'rcs';

export interface ZernioProfile {
  _id: string;
  name: string;
  /** Tu propio id de cliente. Sin esto el ruteo del webhook no funciona. */
  externalId: string | null;
  isDefault?: boolean;
  createdAt?: string;
}

export interface ZernioInboxMessage {
  id: string;
  conversationId: string;
  platform: ZernioPlatform;
  platformMessageId: string;
  direction: 'incoming' | 'outgoing';
  /** `null` cuando el mensaje solo trae adjuntos. */
  text: string | null;
  attachments: {
    type?: string;
    originalType?: string;
    mimeType?: string;
    url: string;
    payload?: { url?: string; voice?: boolean };
  }[];
  sender: {
    id: string;
    name?: string | null;
    username?: string | null;
    phoneNumber?: string | null;
    /** Llave recomendada para WhatsApp cuando el teléfono falta (BSUID). */
    businessScopedUserId?: string;
    contactId?: string;
  };
  sentAt: string;
  isRead: boolean;
}

export interface ZernioMessageEvent {
  /** Id del EVENTO. Sirve para deduplicar entregas, no mensajes. */
  id: string;
  event: 'message.received';
  message: ZernioInboxMessage;
  conversation: {
    id: string;
    platform: ZernioPlatform;
    platformConversationId: string;
    participantId: string;
    participantName?: string | null;
    participantUsername?: string | null;
    status: string;
    contactId?: string;
  };
  account: {
    id: string;
    accountId: string;
    platform: ZernioPlatform;
    username?: string;
    displayName?: string;
    profileId: string;
  };
  timestamp: string;
  /** `externalId` es `null` en el perfil "Default": hay que crearlo por cliente. */
  profiles?: { id: string; externalId: string | null }[];
}

// ------------------------------------------------------------
// Endpoints usados por el adaptador
// ------------------------------------------------------------

/** Perfiles de la cuenta. `externalId` permite recuperar uno sin guardar el id. */
export async function listProfiles(externalId?: string): Promise<ZernioProfile[]> {
  const query = externalId ? `?externalId=${encodeURIComponent(externalId)}` : '';
  const data = await zernioFetch<{ profiles?: ZernioProfile[] }>(
    `/profiles${query}`
  );
  return Array.isArray(data?.profiles) ? data.profiles : [];
}

/**
 * Crea el perfil del cliente. `externalId` es **obligatorio** para nosotros:
 * es lo que hace que el webhook diga de quién es el evento sin consultar nada.
 *
 * Un `409 profile_external_id_conflict` significa que ya existe; el llamador
 * debe usar `details.existingProfileId` en vez de crear otro.
 */
export async function createProfile(
  name: string,
  externalId: string
): Promise<ZernioProfile> {
  const data = await zernioFetch<{ profile: ZernioProfile }>('/profiles', {
    method: 'POST',
    body: { name, externalId },
  });
  return data.profile;
}

/**
 * Los webhooks registrados en la llave, con su secreto y su salud.
 *
 * Se usa para saber con qué secreto está firmando Zernio y si el endpoint
 * sigue activo y cubriendo la cuenta. Sin esto, un secreto rotado o un webhook
 * desactivado tumba el canal en silencio.
 */
export async function getWebhookSettings(): Promise<
  { _id: string; url?: string | null; secret?: string | null; events?: string[]; isActive?: boolean }[]
> {
  const data = await zernioFetch<{ webhooks?: unknown[] }>('/webhooks/settings');
  return Array.isArray(data?.webhooks)
    ? (data.webhooks as { _id: string; url?: string | null; secret?: string | null; events?: string[]; isActive?: boolean }[])
    : [];
}

/** Backfill del historial que Zernio replica sin emitir eventos al conectar. */
export async function listInboxConversations(
  accountId: string,
  opts: { limit?: number; before?: string } = {}
): Promise<unknown> {
  const params = new URLSearchParams({ accountId });
  if (opts.limit) params.set('limit', String(opts.limit));
  if (opts.before) params.set('before', opts.before);
  return zernioFetch(`/inbox/conversations?${params.toString()}`);
}

// El envío saliente NO vive aquí: está en `./send`, que además persiste la
// fila. Un `sendInboxMessage` genérico en este módulo sería una segunda ruta
// de envío con su propio contrato, y dos rutas de envío son dos sitios donde
// equivocarse. El cuerpo del POST lleva `accountId`, no `{ accountId, message }`.
