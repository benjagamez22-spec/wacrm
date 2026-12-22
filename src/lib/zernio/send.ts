/**
 * Envío saliente por Zernio.
 *
 * Lo llama `sendMessageToConversation` cuando la conversación no es de
 * WhatsApp —o cuando el WhatsApp también va por Zernio, que es el caso de la
 * opción B—, antes de tocar `whatsapp_config` y antes de la validación E164:
 * un contacto de Instagram no tiene teléfono y esa validación lo rechazaría.
 *
 * Persiste la fila en `messages` y devuelve los mismos ids que el camino de
 * Meta, para que los llamadores no sepan cuál de los dos se usó.
 *
 * Nota sobre `message_id`: para los mensajes entrantes se guarda el id interno
 * de Zernio; aquí se guarda el id de la **plataforma** (`data.messageId`, que
 * en WhatsApp es el wamid y en Instagram el mid), porque es lo único que
 * devuelve el envío. Ambos son únicos en la práctica y el índice de la 037
 * solo exige unicidad dentro del hilo. Por eso `message.sent` NO se procesa en
 * el webhook: si se procesara, este mismo mensaje entraría por segunda vez con
 * otro id y se duplicaría en la bandeja.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { zernioFetch, type ZernioPlatform } from './client';

/** Mismo error que usa el camino de Meta, para que el llamador no cambie. */
export class ZernioSendError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'ZernioSendError';
    this.code = code;
    this.status = status;
  }
}

export interface ZernioSendParams {
  conversationId: string;
  messageType: string;
  contentText?: string | null;
  mediaUrl?: string | null;
  filename?: string | null;
}

/** Forma de la respuesta de `POST /inbox/conversations/{id}/messages`. */
interface ZernioSendResponse {
  success?: boolean;
  data?: {
    messageId?: string;
    conversationId?: string;
    attachments?: { type?: string; url?: string }[];
  };
}

/** Los tipos de adjunto que Zernio acepta en `attachmentType`. */
function attachmentTypeFor(messageType: string): 'image' | 'video' | 'audio' | 'file' {
  if (messageType === 'image') return 'image';
  if (messageType === 'video') return 'video';
  if (messageType === 'audio') return 'audio';
  return 'file';
}

/**
 * Envía y persiste. Devuelve `{ messageId, whatsappMessageId }` con el mismo
 * contrato que el camino de Meta (`whatsappMessageId` aquí es el id de la
 * plataforma, venga de Instagram o de WhatsApp).
 */
export async function sendViaZernio(
  db: SupabaseClient,
  conversation: {
    id: string;
    channel: string | null;
    external_conversation_id: string | null;
    zernio_account_id: string | null;
  },
  params: ZernioSendParams
): Promise<{ messageId: string; whatsappMessageId: string }> {
  if (!conversation.external_conversation_id) {
    throw new ZernioSendError(
      'bad_request',
      'Esta conversación no está vinculada a Zernio: no tiene id externo.',
      400
    );
  }
  if (!conversation.zernio_account_id) {
    throw new ZernioSendError(
      'bad_request',
      'Falta la cuenta de Zernio de esta conversación. Vuelve a recibir un mensaje del cliente para vincularla, o revisa la migración 040.',
      400
    );
  }

  // Zernio no tiene plantillas fuera de WhatsApp, y dentro de WhatsApp la
  // plantilla exige un objeto con nombre, idioma y componentes aprobados.
  // Se rechaza explícito en vez de mandar algo distinto de lo pedido.
  if (params.messageType === 'template') {
    throw new ZernioSendError(
      'unsupported_message_type',
      'Las plantillas por Zernio aún no están soportadas en este adaptador.',
      400
    );
  }

  const cuerpo: Record<string, unknown> = {
    accountId: conversation.zernio_account_id,
  };

  if (params.mediaUrl) {
    cuerpo.attachmentUrl = params.mediaUrl;
    cuerpo.attachmentType = attachmentTypeFor(params.messageType);
    if (params.messageType === 'document' && params.filename) {
      cuerpo.attachmentName = params.filename;
    }
    // Zernio permite texto junto al adjunto en algunas plataformas; en
    // Instagram y Facebook lo manda como dos mensajes y avisa en `messageIds`.
    if (params.contentText?.trim()) cuerpo.message = params.contentText;
  } else {
    if (!params.contentText?.trim()) {
      throw new ZernioSendError('bad_request', 'El mensaje no tiene contenido.', 400);
    }
    cuerpo.message = params.contentText;
  }

  const respuesta = await zernioFetch<ZernioSendResponse>(
    `/inbox/conversations/${encodeURIComponent(conversation.external_conversation_id)}/messages`,
    {
      method: 'POST',
      body: cuerpo,
      // Un envío no es idempotente: si el cliente reintenta tras un timeout,
      // la misma llave evita el mensaje duplicado durante 24 h.
      idempotencyKey: `wacrm-${conversation.id}-${Date.now()}`,
    }
  ).catch((error: unknown) => {
    const mensaje = error instanceof Error ? error.message : String(error);
    // El 400 de "fuera de la ventana de mensajería" es el fallo más común y
    // el operador necesita leerlo tal cual, no como un 500 genérico.
    throw new ZernioSendError('zernio_send_failed', mensaje, 502);
  });

  const idPlataforma = respuesta?.data?.messageId;
  if (!idPlataforma) {
    // Zernio respondió 2xx pero sin id (pasa en Reddit). El mensaje salió;
    // se guarda igual con un id sintético para no perder la fila.
    console.warn('[zernio] envío sin messageId en la respuesta:', JSON.stringify(respuesta).slice(0, 200));
  }

  const ahora = new Date().toISOString();
  const { data: fila, error } = await db
    .from('messages')
    .insert({
      conversation_id: conversation.id,
      sender_type: 'agent',
      content_type: params.mediaUrl ? attachmentTypeFor(params.messageType) : 'text',
      content_text: params.contentText ?? null,
      media_url: params.mediaUrl ?? null,
      message_id: idPlataforma ?? `zernio-sent-${crypto.randomUUID()}`,
      status: 'sent',
      created_at: ahora,
    })
    .select('id')
    .single();

  if (error) {
    // El mensaje ya salió: no se puede "desenviar". Se registra para que la
    // bandeja lo recupere por el webhook si llegara.
    console.error('[zernio] enviado pero no persistido:', error.message);
    throw new ZernioSendError('persist_failed', 'El mensaje salió pero no se pudo guardar.', 500);
  }

  await db
    .from('conversations')
    .update({
      last_message_text: params.contentText ?? '[adjunto]',
      last_message_at: ahora,
      updated_at: ahora,
    })
    .eq('id', conversation.id);

  return {
    messageId: fila.id,
    whatsappMessageId: idPlataforma ?? '',
  };
}

/** Solo para tipar el canal en logs; evita el `any` en la ruta. */
export type { ZernioPlatform };
