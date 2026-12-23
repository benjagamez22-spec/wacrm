// ============================================================
// Retell call-lifecycle webhook -> wacrm.
//
// `call_ended` creates/updates the call, links (or creates) the contact
// and a `channel='voice'` conversation, and stores the transcript as
// messages. `call_analyzed` adds Retell's call summary as a contact
// note. Both are idempotent: Retell retries webhooks up to 3 times.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { findOrCreateContact } from '@/lib/api/v1/contacts';
import { decrypt } from '@/lib/whatsapp/encryption';
import { isValidE164 } from '@/lib/whatsapp/phone-utils';

import type { VoiceAgentRow } from './agent-setup';
import { transcriptTurnsFromRetellCall } from './transcript';

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export async function getVoiceAgentByAgentId(
  db: SupabaseClient,
  agentId: string
): Promise<VoiceAgentRow | null> {
  const { data, error } = await db
    .from('voice_agents')
    .select('*')
    .eq('agent_id', agentId)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer voice_agents: ${error.message}`);
  return (data as VoiceAgentRow | null) ?? null;
}

export function decryptVoiceAgentApiKey(row: VoiceAgentRow): string {
  return decrypt(row.api_key_encrypted);
}

function phoneFromCall(call: JsonRecord): string | null {
  const dynamic = isRecord(call.retell_llm_dynamic_variables)
    ? call.retell_llm_dynamic_variables
    : null;
  const metadata = isRecord(call.metadata) ? call.metadata : null;
  for (const candidate of [call.from_number, dynamic?.user_number, metadata?.phone]) {
    if (typeof candidate !== 'string') continue;
    const value = candidate.trim();
    if (value && isValidE164(value)) return value;
  }
  return null;
}

function callName(call: JsonRecord): string | null {
  const metadata = isRecord(call.metadata) ? call.metadata : null;
  const dynamic = isRecord(call.retell_llm_dynamic_variables)
    ? call.retell_llm_dynamic_variables
    : null;
  return (
    str(metadata?.name) ||
    str(dynamic?.customer_name) ||
    str(dynamic?.name) ||
    null
  );
}

function callSummary(call: JsonRecord): string | null {
  const analysis = isRecord(call.call_analysis) ? call.call_analysis : null;
  return (
    str(analysis?.call_summary) ||
    str(analysis?.summary) ||
    str(call.summary) ||
    null
  );
}

function timestamp(value: unknown): string | null {
  const ms = num(value);
  if (ms === null || ms <= 0) return null;
  return new Date(ms).toISOString();
}

function buildCallPatch(call: JsonRecord, agent: VoiceAgentRow): JsonRecord {
  const patch: JsonRecord = {};
  const agentId = str(call.agent_id) || agent.agent_id;
  if (agentId) patch.agent_id = agentId;

  const direction = str(call.direction);
  if (direction) patch.direction = direction;
  const from = str(call.from_number);
  if (from) patch.from_number = from;
  const to = str(call.to_number);
  if (to) patch.to_number = to;
  const status = str(call.call_status) || str(call.status);
  if (status) patch.status = status;
  const reason = str(call.disconnection_reason);
  if (reason) patch.disconnection_reason = reason;

  const startedAt = timestamp(call.start_timestamp);
  if (startedAt) patch.started_at = startedAt;
  const endedAt = timestamp(call.end_timestamp);
  if (endedAt) patch.ended_at = endedAt;

  const durationMs = num(call.duration_ms);
  const startMs = num(call.start_timestamp);
  const endMs = num(call.end_timestamp);
  if (durationMs !== null && durationMs >= 0) {
    patch.duration_seconds = Math.floor(durationMs / 1000);
  } else if (startMs !== null && endMs !== null && endMs >= startMs) {
    patch.duration_seconds = Math.floor((endMs - startMs) / 1000);
  }

  const transcript = str(call.transcript);
  if (transcript) patch.transcript = transcript;
  if (Array.isArray(call.transcript_object)) {
    patch.transcript_object = call.transcript_object;
  }
  const recording = str(call.recording_url);
  if (recording) patch.recording_url = recording;
  if (isRecord(call.call_analysis)) patch.call_analysis = call.call_analysis;
  const summary = callSummary(call);
  if (summary) patch.summary = summary;
  return patch;
}

interface VoiceCallRow {
  id: string;
  account_id: string;
  call_id: string;
  from_number: string | null;
  contact_id: string | null;
  conversation_id: string | null;
  transcript_saved_at: string | null;
  summary_saved_at: string | null;
  [key: string]: unknown;
}

async function upsertVoiceCall(
  db: SupabaseClient,
  agent: VoiceAgentRow,
  callId: string,
  patch: JsonRecord
): Promise<VoiceCallRow> {
  const { data: existing, error } = await db
    .from('voice_calls')
    .select('*')
    .eq('call_id', callId)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer voice_calls: ${error.message}`);

  if (existing) {
    const row = existing as VoiceCallRow;
    if (row.account_id !== agent.account_id) {
      throw new Error('El call_id pertenece a otra cuenta.');
    }
    if (Object.keys(patch).length > 0) {
      const { data: updated, error: updateError } = await db
        .from('voice_calls')
        .update(patch)
        .eq('id', row.id)
        .select('*')
        .single();
      if (updateError) throw new Error(`No se pudo actualizar voice_calls: ${updateError.message}`);
      return updated as VoiceCallRow;
    }
    return row;
  }

  const inserted = await db
    .from('voice_calls')
    .insert({ account_id: agent.account_id, call_id: callId, ...patch })
    .select('*')
    .single();
  if (inserted.error) {
    if (inserted.error.code === '23505') {
      const retry = await db
        .from('voice_calls')
        .select('*')
        .eq('call_id', callId)
        .maybeSingle();
      if (retry.data) {
        const row = retry.data as VoiceCallRow;
        if (row.account_id !== agent.account_id) {
          throw new Error('El call_id pertenece a otra cuenta.');
        }
        if (Object.keys(patch).length > 0) {
          const { data: updated, error: updateError } = await db
            .from('voice_calls')
            .update(patch)
            .eq('id', row.id)
            .select('*')
            .single();
          if (updateError) throw new Error(`No se pudo actualizar voice_calls: ${updateError.message}`);
          return updated as VoiceCallRow;
        }
        return row;
      }
    }
    throw new Error(`No se pudo crear voice_calls: ${inserted.error.message}`);
  }
  return inserted.data as VoiceCallRow;
}

async function accountOwner(db: SupabaseClient, accountId: string): Promise<string> {
  const { data, error } = await db
    .from('accounts')
    .select('owner_user_id')
    .eq('id', accountId)
    .maybeSingle();
  if (error || !data?.owner_user_id) {
    throw new Error('No se pudo resolver el dueño de la cuenta.');
  }
  return data.owner_user_id as string;
}

async function resolveVoiceContact(
  db: SupabaseClient,
  agent: VoiceAgentRow,
  ownerUserId: string,
  call: JsonRecord,
  callId: string,
  fallbackPhone: string | null = null
): Promise<string> {
  const fallback = fallbackPhone?.trim() ?? '';
  const phone =
    phoneFromCall(call) || (fallback && isValidE164(fallback) ? fallback : null);
  if (phone) {
    const contact = await findOrCreateContact(db, agent.account_id, ownerUserId, {
      phone,
      name: callName(call),
    });
    return contact.id;
  }

  // Llamada web sin teléfono: ficha sintética por call_id, para no
  // confundirla con un paciente real ni duplicarla si el webhook reintenta.
  const { data: existing, error } = await db
    .from('contacts')
    .select('id')
    .eq('account_id', agent.account_id)
    .eq('channel', 'voice')
    .eq('external_contact_id', callId)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer el contacto de voz: ${error.message}`);
  if (existing) return existing.id as string;

  const name = callName(call) || 'Llamada web';

  const inserted = await db
    .from('contacts')
    .insert({
      account_id: agent.account_id,
      user_id: ownerUserId,
      phone: null,
      name,
      channel: 'voice',
      external_contact_id: callId,
    })
    .select('id')
    .single();
  if (inserted.error || !inserted.data) {
    if (inserted.error?.code === '23505') {
      const retry = await db
        .from('contacts')
        .select('id')
        .eq('account_id', agent.account_id)
        .eq('channel', 'voice')
        .eq('external_contact_id', callId)
        .maybeSingle();
      if (retry.data) return retry.data.id as string;
    }
    throw new Error(`No se pudo crear el contacto de voz: ${inserted.error?.message ?? 'sin detalle'}`);
  }
  return inserted.data.id as string;
}

async function ensureVoiceConversation(
  db: SupabaseClient,
  agent: VoiceAgentRow,
  ownerUserId: string,
  contactId: string,
  callId: string,
  startedAt: string | null
): Promise<string> {
  // 1) The same call retried: it already has its voice conversation.
  const byExternal = await db
    .from('conversations')
    .select('id')
    .eq('account_id', agent.account_id)
    .eq('channel', 'voice')
    .eq('external_conversation_id', callId)
    .maybeSingle();
  if (byExternal.error) {
    throw new Error(`No se pudo leer la conversación de voz: ${byExternal.error.message}`);
  }
  if (byExternal.data) return byExternal.data.id as string;

  // 2) One conversation per (account, contact) (migration 036). A call
  // from a contact who already has a WhatsApp thread is appended there
  // instead of failing against the unique index.
  const byContact = await db
    .from('conversations')
    .select('id')
    .eq('account_id', agent.account_id)
    .eq('contact_id', contactId)
    .maybeSingle();
  if (byContact.error) {
    throw new Error(`No se pudo leer la conversación del contacto: ${byContact.error.message}`);
  }
  if (byContact.data) {
    await db
      .from('conversations')
      .update({ status: 'open', updated_at: new Date().toISOString() })
      .eq('id', byContact.data.id);
    return byContact.data.id as string;
  }

  const insert = await db
    .from('conversations')
    .insert({
      account_id: agent.account_id,
      user_id: ownerUserId,
      contact_id: contactId,
      channel: 'voice',
      external_conversation_id: callId,
      status: 'open',
      unread_count: 0,
      ...(startedAt ? { created_at: startedAt } : {}),
    })
    .select('id')
    .single();
  if (insert.error || !insert.data) {
    if (insert.error?.code === '23505') {
      // Lost a race against another write for the same contact or call.
      const retry = await db
        .from('conversations')
        .select('id')
        .eq('account_id', agent.account_id)
        .eq('contact_id', contactId)
        .maybeSingle();
      if (retry.data) return retry.data.id as string;
    }
    throw new Error(`No se pudo crear la conversación de voz: ${insert.error?.message ?? 'sin detalle'}`);
  }
  return insert.data.id as string;
}

async function saveTranscript(
  db: SupabaseClient,
  agent: VoiceAgentRow,
  call: JsonRecord,
  callId: string,
  conversationId: string,
  alreadySaved: string | null
): Promise<void> {
  if (alreadySaved) return;
  const turns = transcriptTurnsFromRetellCall(call);
  if (turns.length === 0) return;

  const { data: existing, error: readError } = await db
    .from('messages')
    .select('message_id')
    .eq('conversation_id', conversationId)
    .not('message_id', 'is', null);
  if (readError) throw new Error(`No se pudieron leer los mensajes: ${readError.message}`);
  const present = new Set(
    ((existing ?? []) as { message_id: string | null }[])
      .map((row) => row.message_id)
      .filter((id): id is string => typeof id === 'string')
  );

  const startMs = num(call.start_timestamp) ?? Date.now();
  const endMsRaw = num(call.end_timestamp);
  const endMs =
    endMsRaw !== null && endMsRaw >= startMs
      ? endMsRaw
      : startMs + Math.max(1000, turns.length * 1000);

  const rows = turns
    .map((turn, index) => {
      const messageId = `${callId}:${index}`;
      if (present.has(messageId)) return null;
      const fraction = turns.length <= 1 ? 0 : index / (turns.length - 1);
      const createdAt = new Date(startMs + Math.round((endMs - startMs) * fraction)).toISOString();
      return {
        conversation_id: conversationId,
        sender_type: turn.role === 'agent' ? 'agent' : 'customer',
        content_type: 'text',
        content_text: turn.content,
        message_id: messageId,
        status: turn.role === 'agent' ? 'sent' : 'delivered',
        created_at: createdAt,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  if (rows.length > 0) {
    const { error } = await db.from('messages').insert(rows);
    // 23505: another retry/event inserted the same turn first — idempotent.
    if (error && error.code !== '23505') {
      throw new Error(`No se pudo guardar la transcripción: ${error.message}`);
    }
  }

  const last = turns[turns.length - 1];
  const { error: convError } = await db
    .from('conversations')
    .update({
      last_message_text: last.content,
      last_message_at: new Date(endMs).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversationId);
  if (convError) throw new Error(`No se pudo actualizar la conversación: ${convError.message}`);

  const { error: callError } = await db
    .from('voice_calls')
    .update({ transcript_saved_at: new Date().toISOString() })
    .eq('account_id', agent.account_id)
    .eq('call_id', callId);
  if (callError) throw new Error(`No se pudo marcar la transcripción: ${callError.message}`);
}

async function saveSummary(
  db: SupabaseClient,
  agent: VoiceAgentRow,
  call: JsonRecord,
  callId: string,
  contactId: string,
  ownerUserId: string,
  alreadySaved: string | null
): Promise<void> {
  const summary = callSummary(call);
  if (!summary) return;

  const patch: JsonRecord = { summary };
  if (isRecord(call.call_analysis)) patch.call_analysis = call.call_analysis;
  const { error: callError } = await db
    .from('voice_calls')
    .update(patch)
    .eq('account_id', agent.account_id)
    .eq('call_id', callId);
  if (callError) throw new Error(`No se pudo guardar el resumen de la llamada: ${callError.message}`);

  if (alreadySaved) return;

  const { data: claimed, error: claimError } = await db
    .from('voice_calls')
    .update({ summary_saved_at: new Date().toISOString() })
    .eq('account_id', agent.account_id)
    .eq('call_id', callId)
    .is('summary_saved_at', null)
    .select('id')
    .maybeSingle();
  if (claimError) throw new Error(`No se pudo reservar el resumen: ${claimError.message}`);
  if (!claimed) return;

  const noteText = `📞 Resumen automático de la llamada\n\n${summary}`;
  const { error: noteError } = await db.from('contact_notes').insert({
    account_id: agent.account_id,
    contact_id: contactId,
    user_id: ownerUserId,
    note_text: noteText,
  });
  if (noteError) {
    await db
      .from('voice_calls')
      .update({ summary_saved_at: null })
      .eq('account_id', agent.account_id)
      .eq('call_id', callId);
    throw new Error(`No se pudo guardar la nota del resumen: ${noteError.message}`);
  }
}

export interface RetellWebhookPayload {
  event?: string;
  call?: JsonRecord;
}

export interface RetellWebhookResult {
  processed: boolean;
  event?: string;
  callId?: string;
  conversationId?: string;
  contactId?: string;
}

export async function processRetellWebhook(
  db: SupabaseClient,
  agent: VoiceAgentRow,
  payload: RetellWebhookPayload
): Promise<RetellWebhookResult> {
  const event = str(payload.event);
  if (event !== 'call_ended' && event !== 'call_analyzed') {
    return { processed: false };
  }
  const call = isRecord(payload.call) ? payload.call : null;
  const callId = call ? str(call.call_id) : null;
  if (!call || !callId) return { processed: false, event };

  const patch = buildCallPatch(call, agent);
  const row = await upsertVoiceCall(db, agent, callId, patch);
  const ownerUserId = await accountOwner(db, agent.account_id);

  let contactId = row.contact_id;
  if (!contactId) {
    // A web call may already have learned the caller's phone through an
    // agenda tool. Use that before falling back to a synthetic contact.
    contactId = await resolveVoiceContact(
      db,
      agent,
      ownerUserId,
      call,
      callId,
      row.from_number
    );
    const { error } = await db
      .from('voice_calls')
      .update({ contact_id: contactId })
      .eq('id', row.id);
    if (error) throw new Error(`No se pudo enlazar el contacto: ${error.message}`);
  }

  let conversationId = row.conversation_id;
  if (!conversationId) {
    const startedAt = timestamp(call.start_timestamp);
    conversationId = await ensureVoiceConversation(
      db,
      agent,
      ownerUserId,
      contactId,
      callId,
      startedAt
    );
    const { error } = await db
      .from('voice_calls')
      .update({ conversation_id: conversationId })
      .eq('id', row.id);
    if (error) throw new Error(`No se pudo enlazar la conversación: ${error.message}`);
  }

  await saveTranscript(db, agent, call, callId, conversationId, row.transcript_saved_at);
  await saveSummary(db, agent, call, callId, contactId, ownerUserId, row.summary_saved_at);

  return {
    processed: true,
    event,
    callId,
    conversationId,
    contactId,
  };
}
