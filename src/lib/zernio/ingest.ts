/**
 * Ingesta de eventos de Zernio en las tablas de wacrm.
 *
 * Traduce un `message.received` de Zernio a las filas de `contacts`,
 * `conversations` y `messages`, que es lo que la bandeja ya sabe dibujar.
 *
 * Tres decisiones que importan:
 *
 *  - **El id del mensaje que se guarda es el de Zernio** (`message.id`), no el
 *    de la plataforma. Es el que se mantiene estable entre reentregas, y es lo
 *    que hace que el índice único de la 037 colapse los duplicados.
 *
 *  - **`created_at` sale de `sentAt`, no de la hora de llegada.** Ese valor es
 *    lo que abre o cierra la ventana de 24 h. Ver la nota en `client.ts`.
 *
 *  - **`user_id` se atribuye al dueño de la cuenta.** `contacts.user_id` y
 *    `conversations.user_id` siguen siendo NOT NULL desde la 001: son columnas
 *    de auditoría, ya no de tenencia. Se usa `accounts.owner_user_id`, que es
 *    el mismo criterio que el webhook de WhatsApp aplica con el dueño de la
 *    configuración.
 *
 * La descarga de adjuntos es best-effort: si falla, el mensaje se guarda sin
 * media y se registra el motivo. Nunca se pierde el mensaje por una imagen.
 */

import { supabaseAdmin } from '@/lib/automations/admin-client';
import { buildMediaPath } from '@/lib/storage/upload-media';
import {
  zernioSentAt,
  type ZernioInboxMessage,
  type ZernioMessageEvent,
} from './client';

/** Mismo bucket que usa la bandeja para los adjuntos que sube un agente. */
const BUCKET = 'chat-media';

/** `messages.content_type` tiene un CHECK; estos son los valores permitidos. */
const ALLOWED = new Set([
  'text',
  'image',
  'document',
  'audio',
  'video',
  'location',
  'template',
  'interactive',
]);

const MEDIA_TIMEOUT_MS = 8_000;
const MAX_ATTACHMENTS = 3;

export type IngestResult =
  | {
      status: 'inserted';
      conversationId: string;
      messageRowId: string;
      accountId: string;
      /** El mensaje trae adjuntos y hay que traerlos después de responder. */
      pendingMedia: boolean;
    }
  | { status: 'duplicate' }
  | { status: 'unlinked_profile'; profileId: string }
  | { status: 'skipped'; reason: string };

/** Traduce el tipo de adjunto de Zernio al content_type de wacrm. */
function contentTypeFor(message: ZernioInboxMessage): string {
  const first = message.attachments?.[0];
  if (!first) return 'text';

  const tipo = (first.type ?? '').toLowerCase();
  if (tipo === 'image' || tipo === 'sticker') return 'image';
  if (tipo === 'video') return 'video';
  if (tipo === 'audio') return 'audio';
  if (tipo === 'file') return 'document';
  // `share` (un reel o post compartido) no tiene equivalente: se guarda como
  // texto para no romper el CHECK de content_type.
  return 'text';
}

/** Texto de reserva cuando el mensaje solo trae adjuntos. */
function fallbackText(message: ZernioInboxMessage): string {
  const first = message.attachments?.[0];
  const tipo = first?.originalType ?? first?.type ?? 'adjunto';
  return `[${tipo}]`;
}

/**
 * Descarga un adjunto y lo guarda en el bucket de chat.
 *
 * El contrato de la URL cambia por plataforma: en Instagram y Messenger es una
 * CDN firmada que expira; en WhatsApp apunta a un endpoint de Zernio que exige
 * la llave. Por eso se manda el Bearer cuando la plataforma es WhatsApp.
 *
 * Devuelve la URL pública del archivo guardado, o `null` si no se pudo.
 */
async function persistAttachment(
  accountId: string,
  message: ZernioInboxMessage
): Promise<string | null> {
  const adjuntos = (message.attachments ?? []).slice(0, MAX_ATTACHMENTS);
  const primero = adjuntos[0];
  if (!primero?.url) return null;

  const admin = supabaseAdmin();

  try {
    const headers: Record<string, string> = {};
    if (message.platform === 'whatsapp' && process.env.ZERNIO_API_KEY) {
      headers.Authorization = `Bearer ${process.env.ZERNIO_API_KEY}`;
    }

    const res = await fetch(primero.url, {
      headers,
      signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(
        `[zernio] adjunto no descargado (${res.status}): ${primero.url.slice(0, 80)}`
      );
      return null;
    }

    const bytes = Buffer.from(await res.arrayBuffer());
    const mime = primero.mimeType ?? res.headers.get('content-type') ?? 'application/octet-stream';
    const nombre = `${message.id}.${mime.split('/')[1]?.split(';')[0] ?? 'bin'}`;
    const ruta = buildMediaPath(accountId, nombre);

    const { error } = await admin.storage.from(BUCKET).upload(ruta, bytes, {
      contentType: mime,
      upsert: true,
    });
    if (error) {
      console.warn(`[zernio] no se pudo guardar el adjunto: ${error.message}`);
      return null;
    }

    return admin.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl;
  } catch (error) {
    // Timeout o red: el mensaje se guarda igual, sin media.
    console.warn(
      `[zernio] fallo al traer adjunto: ${error instanceof Error ? error.message : String(error)}`
    );
    return null;
  }
}

/** Busca la cuenta de wacrm que corresponde al perfil de Zernio del evento. */
async function resolveAccount(
  profileId: string | undefined
): Promise<{ id: string; owner_user_id: string } | null> {
  if (!profileId) return null;
  const { data } = await supabaseAdmin()
    .from('accounts')
    .select('id, owner_user_id')
    .eq('zernio_profile_id', profileId)
    .maybeSingle();
  return data ?? null;
}

/** Contacto por (cuenta, canal, id externo). Crea si no existe. */
async function resolveContact(
  accountId: string,
  ownerUserId: string,
  channel: string,
  message: ZernioInboxMessage
): Promise<{ id: string } | null> {
  // Zernio mantiene su propio registro de contactos: `sender.contactId` es
  // estable. El `sender.id` (IGSID/PSID) es el respaldo si aún no lo creó.
  const externalId =
    message.sender?.contactId ?? message.sender?.id ?? undefined;
  if (!externalId) return null;

  const admin = supabaseAdmin();

  const { data: existente } = await admin
    .from('contacts')
    .select('id')
    .eq('account_id', accountId)
    .eq('channel', channel)
    .eq('external_contact_id', externalId)
    .maybeSingle();

  if (existente) {
    // Refrescar el nombre si llegó mejor que lo que había.
    const nombre = message.sender?.name ?? null;
    if (nombre) {
      await admin
        .from('contacts')
        .update({ name: nombre, updated_at: new Date().toISOString() })
        .eq('id', existente.id);
    }
    return { id: existente.id };
  }

  const { data: creado, error } = await admin
    .from('contacts')
    .insert({
      account_id: accountId,
      user_id: ownerUserId,
      channel,
      external_contact_id: externalId,
      name: message.sender?.name ?? null,
      username: message.sender?.username ?? null,
      // Puede ser null: un contacto de Instagram no tiene teléfono.
      phone: message.sender?.phoneNumber ?? null,
    })
    .select('id')
    .single();

  if (error) {
    console.error('[zernio] no se pudo crear el contacto:', error.message);
    return null;
  }
  return { id: creado.id };
}

/** Conversación por (cuenta, canal, id externo). Crea si no existe. */
async function resolveConversation(
  accountId: string,
  ownerUserId: string,
  channel: string,
  contactId: string,
  externalConversationId: string,
  zernioAccountId: string | null
): Promise<{ id: string; unread_count: number | null } | null> {
  const admin = supabaseAdmin();

  const { data: existente } = await admin
    .from('conversations')
    .select('id, unread_count, zernio_account_id')
    .eq('account_id', accountId)
    .eq('channel', channel)
    .eq('external_conversation_id', externalConversationId)
    .maybeSingle();

  if (existente) {
    // Si la conversación se creó antes de que existiera la columna (o de un
    // evento sin bloque `account`), se rellena ahora: sin este id no se puede
    // responder por Zernio.
    if (!existente.zernio_account_id && zernioAccountId) {
      await admin
        .from('conversations')
        .update({ zernio_account_id: zernioAccountId })
        .eq('id', existente.id);
    }
    return { id: existente.id, unread_count: existente.unread_count };
  }

  const { data: creada, error } = await admin
    .from('conversations')
    .insert({
      account_id: accountId,
      user_id: ownerUserId,
      contact_id: contactId,
      channel,
      external_conversation_id: externalConversationId,
      zernio_account_id: zernioAccountId,
      status: 'open',
    })
    .select('id, unread_count')
    .single();

  if (error) {
    // Carrera: dos entregas del mismo hilo a la vez. Releer.
    const { data: reintento } = await admin
      .from('conversations')
      .select('id, unread_count')
      .eq('account_id', accountId)
      .eq('channel', channel)
      .eq('external_conversation_id', externalConversationId)
      .maybeSingle();
    if (reintento) return reintento;
    console.error('[zernio] no se pudo crear la conversación:', error.message);
    return null;
  }
  return creada;
}

/**
 * Procesa un `message.received`. Idempotente por `message.id`: si el índice
 * único de la 037 ya lo tiene, devuelve `duplicate` sin tocar nada.
 */
export async function ingestZernioMessage(
  event: ZernioMessageEvent
): Promise<IngestResult> {
  const message = event.message;
  if (!message?.id || !event.conversation?.id) {
    return { status: 'skipped', reason: 'evento sin message.id o conversation.id' };
  }

  const profileId = event.profiles?.[0]?.id ?? event.account?.profileId;
  const account = await resolveAccount(profileId);
  if (!account) {
    return { status: 'unlinked_profile', profileId: profileId ?? '(sin profileId)' };
  }

  const channel = (event.message.platform ?? event.account?.platform ?? 'whatsapp') as string;
  // El id de la CUENTA conectada, no el del perfil: es lo que exige el POST
  // de envío para saber por cuál de las cuentas del perfil responder.
  const zernioAccountId = event.account?.accountId ?? event.account?.id ?? null;

  const contact = await resolveContact(account.id, account.owner_user_id, channel, message);
  if (!contact) return { status: 'skipped', reason: 'no se pudo resolver el contacto' };

  const conversation = await resolveConversation(
    account.id,
    account.owner_user_id,
    channel,
    contact.id,
    event.conversation.id,
    zernioAccountId
  );
  if (!conversation) return { status: 'skipped', reason: 'no se pudo resolver la conversación' };

  const entrante = message.direction === 'incoming';
  const contentType = contentTypeFor(message);
  const texto = message.text?.trim() ? message.text : contentType === 'text' ? fallbackText(message) : null;
  const tieneAdjuntos = contentType !== 'text' && (message.attachments?.length ?? 0) > 0;

  const { data: insertado, error } = await supabaseAdmin()
    .from('messages')
    .insert({
      conversation_id: conversation.id,
      sender_type: entrante ? 'customer' : 'agent',
      content_type: ALLOWED.has(contentType) ? contentType : 'text',
      content_text: texto,
      // El adjunto se rellena después, en `after()`, para no arriesgar el
      // plazo de 5 s que Zernio da para responder.
      media_url: null,
      message_id: message.id,
      status: entrante ? 'delivered' : 'sent',
      created_at: zernioSentAt(message.sentAt).toISOString(),
    })
    .select('id')
    .single();

  if (error) {
    // 23505 = choque con el índice único (conversation_id, message_id):
    // esta entrega ya se procesó.
    if (error.code === '23505') return { status: 'duplicate' };
    console.error('[zernio] no se pudo insertar el mensaje:', error.message);
    return { status: 'skipped', reason: error.message };
  }

  // Solo los entrantes suben el contador de no leídos.
  const ahora = new Date().toISOString();
  await supabaseAdmin()
    .from('conversations')
    .update({
      last_message_text: texto ?? (tieneAdjuntos ? '[adjunto]' : null),
      last_message_at: ahora,
      updated_at: ahora,
      ...(entrante ? { unread_count: (conversation.unread_count ?? 0) + 1 } : {}),
    })
    .eq('id', conversation.id);

  return {
    status: 'inserted',
    conversationId: conversation.id,
    messageRowId: insertado.id,
    accountId: account.id,
    pendingMedia: tieneAdjuntos,
  };
}

/**
 * Segundo paso: bajar el adjunto y dejarlo en el bucket.
 *
 * Se llama desde `after()` en la ruta del webhook, cuando la respuesta HTTP ya
 * salió. Es best-effort a propósito: si el adjunto no se puede traer, el
 * mensaje ya está guardado y visible; solo se pierde la imagen, no la
 * conversación.
 */
export async function persistZernioMedia(
  accountId: string,
  messageRowId: string,
  message: ZernioInboxMessage
): Promise<void> {
  const url = await persistAttachment(accountId, message);
  if (!url) return;
  const { error } = await supabaseAdmin()
    .from('messages')
    .update({ media_url: url })
    .eq('id', messageRowId);
  if (error) {
    console.warn('[zernio] no se pudo enlazar el adjunto al mensaje:', error.message);
  }
}
