/**
 * Webhook de Zernio.
 *
 * Zernio entrega **al-menos-una-vez** y exige un `2xx` en menos de 5 segundos;
 * si no, reintenta hasta 7 veces con backoff de hasta 24 h y después manda el
 * evento a su cola muerta.
 *
 * Por eso el orden es este y no otro:
 *
 *   1. Verificar la firma sobre el cuerpo CRUDO. Si se parsea y se vuelve a
 *      serializar antes, la firma deja de coincidir.
 *   2. Reclamar la entrega insertando su id en `zernio_eventos`. La PK es la
 *      garantía de una sola ejecución: dos entregas simultáneas no pueden
 *      pasar las dos.
 *   3. Procesar de forma **síncrona** lo que decide si el mensaje existe
 *      (contacto, conversación, mensaje). Si falla, se libera el reclamo y se
 *      responde 500 para que Zernio reintente — un mensaje perdido es peor que
 *      un reintento.
 *   4. Bajar los adjuntos en `after()`, cuando la respuesta ya salió. Una
 *      imagen lenta no debe costarnos el plazo de 5 s ni el mensaje.
 *
 * Falla cerrado: sin `ZERNIO_WEBHOOK_SECRET` se rechaza toda entrega. Ver la
 * nota en `src/lib/zernio/client.ts`.
 */

import { after, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/automations/admin-client';
import {
  isValidZernioSignature,
  zernioHandlesWhatsApp,
  zernioSignatureFrom,
  type ZernioMessageEvent,
} from '@/lib/zernio/client';
import { ingestZernioMessage, persistZernioMedia } from '@/lib/zernio/ingest';

// `node:crypto` no existe en el runtime de borde.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Diagnóstico. Sirve para comprobar desde fuera que el endpoint está
 * configurado, sin revelar ningún secreto.
 */
export async function GET() {
  return NextResponse.json({
    ok: true,
    secreto_configurado: Boolean(process.env.ZERNIO_WEBHOOK_SECRET),
    llave_configurada: Boolean(process.env.ZERNIO_API_KEY),
    whatsapp_por_zernio: zernioHandlesWhatsApp(),
  });
}

export async function POST(request: Request) {
  const raw = await request.text();
  const firma = zernioSignatureFrom(request.headers);

  if (!isValidZernioSignature(raw, firma, process.env.ZERNIO_WEBHOOK_SECRET ?? null)) {
    return NextResponse.json({ error: 'firma inválida' }, { status: 401 });
  }

  let evento: Partial<ZernioMessageEvent> & { event?: string };
  try {
    evento = JSON.parse(raw);
  } catch {
    // Cuerpo que no es JSON pero con firma válida no debería existir; se
    // confirma para no entrar en un bucle de reintentos inútil.
    console.error('[zernio] cuerpo no-JSON con firma válida');
    return NextResponse.json({ ok: true, ignorado: 'cuerpo no-JSON' });
  }

  const eventId = evento.id;
  if (!eventId) {
    console.error('[zernio] entrega sin id de evento: no se puede deduplicar');
    return NextResponse.json({ error: 'sin id de evento' }, { status: 400 });
  }

  // ── 1. Reclamar la entrega ────────────────────────────────────────
  const { error: claimError } = await supabaseAdmin()
    .from('zernio_eventos')
    .insert({ event_id: eventId, tipo: evento.event ?? 'desconocido' });

  if (claimError) {
    if (claimError.code === '23505') {
      // Ya procesada o en proceso.
      return NextResponse.json({ ok: true, duplicado: true });
    }
    console.error('[zernio] no se pudo registrar el evento:', claimError.message);
    // Sin reclamo no hay garantía de una sola ejecución: mejor que reintente.
    return NextResponse.json({ error: 'no se pudo registrar' }, { status: 500 });
  }

  // ── 2. Procesar ───────────────────────────────────────────────────
  try {
    switch (evento.event) {
      case 'message.received': {
        const completo = evento as ZernioMessageEvent;
        const resultado = await ingestZernioMessage(completo);

        if (resultado.status === 'duplicate') {
          return NextResponse.json({ ok: true, duplicado: true });
        }

        if (resultado.status === 'unlinked_profile') {
          // Reintentar no arregla esto: falta vincular el perfil con una
          // cuenta. Se confirma y se grita en el log, porque un 500 aquí
          // solo acabaría desactivando el webhook a los tres días.
          console.error(
            `[zernio] el perfil ${resultado.profileId} no está vinculado a ninguna cuenta ` +
              '(accounts.zernio_profile_id). El mensaje se descarta.'
          );
          return NextResponse.json({ ok: true, sin_vincular: resultado.profileId });
        }

        if (resultado.status === 'skipped') {
          // Fallo al normalizar (contacto o conversación). Se libera el
          // reclamo y se pide reintento.
          await supabaseAdmin().from('zernio_eventos').delete().eq('event_id', eventId);
          console.error(`[zernio] mensaje no procesado: ${resultado.reason}`);
          return NextResponse.json({ error: 'no procesado' }, { status: 500 });
        }

        // Los adjuntos, después de responder.
        if (resultado.pendingMedia) {
          const { accountId, messageRowId } = resultado;
          const mensaje = completo.message;
          after(async () => {
            await persistZernioMedia(accountId, messageRowId, mensaje);
          });
        }

        return NextResponse.json({
          ok: true,
          conversacion: resultado.conversationId,
          mensaje: resultado.messageRowId,
        });
      }

      default:
        // Se confirma cualquier otro evento: no nos interesa y un reintento
        // no cambiaría nada. Si mañana se añade `message.sent`, su rama va
        // aquí arriba.
        return NextResponse.json({ ok: true, ignorado: evento.event ?? 'sin tipo' });
    }
  } catch (error) {
    // Liberar el reclamo para que el reintento de Zernio sí procese.
    await supabaseAdmin().from('zernio_eventos').delete().eq('event_id', eventId);
    console.error(
      '[zernio] fallo inesperado:',
      error instanceof Error ? error.message : String(error)
    );
    return NextResponse.json({ error: 'fallo inesperado' }, { status: 500 });
  }
}
