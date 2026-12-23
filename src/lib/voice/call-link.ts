// ============================================================
// Link an in-progress Retell call to the real contact.
//
// A web call has no `from_number`, so when the agent asks the caller
// for a phone number (to book, leave a message or look up an
// appointment) wacrm learns who the caller is before the end-of-call
// webhook arrives. By remembering that call_id -> contact here, the
// webhook can attach the conversation, transcript and summary to the
// patient's real record instead of a synthetic "Llamada web" contact.
//
// Only calls authenticated with the account's Retell tools API key are
// linked (voice_agents.tools_api_key_id), so ordinary public-API calls
// are unaffected. Best-effort: failures never break the agenda tool.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';
import { isValidE164 } from '@/lib/whatsapp/phone-utils';

export interface RetellCallLinkContext {
  call_id?: unknown;
  agent_id?: unknown;
  [key: string]: unknown;
}

export async function linkRetellCallToContact(
  db: SupabaseClient,
  accountId: string,
  apiKeyId: string,
  call: RetellCallLinkContext | null | undefined,
  phone: string | null | undefined,
  contactId: string | null | undefined
): Promise<void> {
  try {
    const callId = typeof call?.call_id === 'string' ? call.call_id.trim() : '';
    // "playground" (Retell simulation) and other non-call ids are ignored.
    if (!callId || !callId.startsWith('call_')) return;
    const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
    if (!cleanPhone || !isValidE164(cleanPhone)) return;

    const { data: agent, error: agentError } = await db
      .from('voice_agents')
      .select('agent_id')
      .eq('account_id', accountId)
      .eq('tools_api_key_id', apiKeyId)
      .eq('is_active', true)
      .maybeSingle();
    if (agentError || !agent) return;

    const { data: existing, error: readError } = await db
      .from('voice_calls')
      .select('id, account_id, contact_id, from_number')
      .eq('call_id', callId)
      .maybeSingle();
    if (readError) {
      console.warn('[voice] no se pudo leer voice_calls para enlazar:', readError.message);
      return;
    }
    if (existing) {
      if (existing.account_id !== accountId) return;
      const patch: Record<string, unknown> = {};
      if (!existing.contact_id && contactId) patch.contact_id = contactId;
      if (!existing.from_number) patch.from_number = cleanPhone;
      if (Object.keys(patch).length > 0) {
        const { error } = await db.from('voice_calls').update(patch).eq('id', existing.id);
        if (error) console.warn('[voice] no se pudo actualizar el enlace de la llamada:', error.message);
      }
      return;
    }

    const { error: insertError } = await db.from('voice_calls').insert({
      account_id: accountId,
      call_id: callId,
      agent_id: (agent.agent_id as string | null) ?? null,
      from_number: cleanPhone,
      contact_id: contactId ?? null,
      direction: 'inbound',
    });
    if (insertError) {
      console.warn('[voice] no se pudo crear el enlace de la llamada:', insertError.message);
    }
  } catch (error) {
    console.warn('[voice] fallo best-effort enlazando la llamada con el contacto:', error);
  }
}
