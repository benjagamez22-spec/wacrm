// ============================================================
// Provision / update the Retell voice agent for one wacrm account.
//
// - One agent + one Retell LLM per account.
// - Creates a wacrm API key (agenda + knowledge scopes) for the
//   custom functions and keeps it encrypted.
// - Creates a fresh draft version and publishes it when the account
//   already has an agent (published versions in Retell are immutable).
// - Never stores an API key before Retell accepted it.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { generateApiKey } from '@/lib/api-keys/keys';
import { decrypt, encrypt } from '@/lib/whatsapp/encryption';

import { buildPostCallAnalysisData } from './post-call';
import { buildGreeting, buildVoicePrompt } from './prompt';
import { buildVoiceTools } from './tools';
import {
  RetellError,
  createRetellAgent,
  createRetellAgentVersion,
  createRetellLlm,
  getRetellAgent,
  publishRetellAgentVersion,
  updateRetellAgent,
  updateRetellLlm,
  type RetellAgentPayload,
  type RetellLlmPayload,
} from './retell';

export class VoiceError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'VoiceError';
    this.code = code;
    this.status = status;
  }
}

export interface VoiceAgentRow {
  id: string;
  account_id: string;
  provider: string;
  agent_name: string | null;
  clinic_name: string | null;
  language: string;
  voice_id: string | null;
  agent_id: string | null;
  llm_id: string | null;
  phone_number: string | null;
  transfer_number: string | null;
  greeting: string | null;
  api_key_encrypted: string;
  tools_api_key_id: string | null;
  tools_api_key_encrypted: string | null;
  is_active: boolean;
  provisioned_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProvisionVoiceInput {
  apiKey?: string | null;
  agentName?: string | null;
  clinicName?: string | null;
  voiceId?: string | null;
  language?: string | null;
  greeting?: string | null;
  transferNumber?: string | null;
  timezone?: string | null;
  model?: string | null;
  userId: string;
}

export interface ProvisionVoiceResult {
  agentId: string;
  llmId: string;
  version: number;
  published: boolean;
  created: boolean;
  updated: boolean;
  agentName: string;
  clinicName: string;
  language: string;
  voiceId: string;
  timezone: string;
  phoneNumber: string | null;
  transferNumber: string | null;
  webhookUrl: string;
}

const VOICE_TOOL_SCOPES = ['agenda:read', 'agenda:write', 'knowledge:read'];
const E164_RE = /^\+[1-9]\d{7,14}$/;

function clean(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function publicBaseUrl(): string {
  const raw = (process.env.WACRM_PUBLIC_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim();
  const base = raw.replace(/\/$/, '');
  if (!/^https:\/\//i.test(base)) {
    throw new VoiceError(
      'public_url_required',
      'Necesito una URL pública https de la aplicación (NEXT_PUBLIC_SITE_URL) para que el servicio de voz pueda llamar a las herramientas.',
      400
    );
  }
  return base;
}

function isValidTimeZone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function retellError(error: RetellError): VoiceError {
  const status =
    error.status === 401
      ? 400
      : error.status === 0 || error.status >= 500
        ? 502
        : 400;
  const message =
    error.status === 401
      ? 'El servicio de voz no acepta la API key (401). Créala de nuevo desde el panel del servicio de voz.'
      : error.message;
  return new VoiceError('retell_error', message, status);
}

export async function getVoiceAgent(
  db: SupabaseClient,
  accountId: string
): Promise<VoiceAgentRow | null> {
  const { data, error } = await db
    .from('voice_agents')
    .select('*')
    .eq('account_id', accountId)
    .maybeSingle();
  if (error) {
    throw new VoiceError('db_error', 'No se pudo leer la configuración de voz.', 500);
  }
  return (data as VoiceAgentRow | null) ?? null;
}

async function getAccount(
  db: SupabaseClient,
  accountId: string
): Promise<{ name: string; owner_user_id: string }> {
  const { data, error } = await db
    .from('accounts')
    .select('name, owner_user_id')
    .eq('id', accountId)
    .maybeSingle();
  if (error || !data) {
    throw new VoiceError('account_not_found', 'No se encontró la cuenta.', 404);
  }
  return data as { name: string; owner_user_id: string };
}

async function ensureToolsApiKey(
  db: SupabaseClient,
  accountId: string,
  userId: string,
  existing: VoiceAgentRow | null
): Promise<{ id: string; plaintext: string; encrypted: string; created: boolean }> {
  if (existing?.tools_api_key_id && existing.tools_api_key_encrypted) {
    try {
      const plaintext = decrypt(existing.tools_api_key_encrypted);
      const { data: keyRow } = await db
        .from('api_keys')
        .select('id, revoked_at, expires_at')
        .eq('id', existing.tools_api_key_id)
        .eq('account_id', accountId)
        .maybeSingle();
      const expired =
        keyRow?.expires_at && new Date(keyRow.expires_at).getTime() <= Date.now();
      if (keyRow && !keyRow.revoked_at && !expired) {
        return {
          id: existing.tools_api_key_id,
          plaintext,
          encrypted: existing.tools_api_key_encrypted,
          created: false,
        };
      }
    } catch {
      // Ciphertext unreadable/rotated: generate a new key below.
    }
  }

  const generated = generateApiKey();
  const { data, error } = await db
    .from('api_keys')
    .insert({
      account_id: accountId,
      created_by: userId,
      name: 'Agente de voz',
      key_prefix: generated.prefix,
      key_hash: generated.hash,
      scopes: VOICE_TOOL_SCOPES,
    })
    .select('id')
    .single();
  if (error || !data) {
    throw new VoiceError('tools_key_error', 'No se pudo crear la llave de API para las herramientas de voz.', 500);
  }
  return {
    id: data.id as string,
    plaintext: generated.plaintext,
    encrypted: encrypt(generated.plaintext),
    created: true,
  };
}

function buildAgentSettings(params: {
  baseUrl: string;
  agentName: string;
  voiceId: string;
  language: string;
  timezone: string;
  transferNumber: string | null;
}): RetellAgentPayload {
  return {
    agent_name: params.agentName,
    voice_id: params.voiceId,
    voice_speed: 0.9,
    language: params.language,
    timezone: params.timezone,
    webhook_url: `${params.baseUrl}/api/voice/agent/webhook`,
    webhook_events: ['call_ended', 'call_analyzed'],
    opt_in_signed_url: true,
    end_call_after_silence_ms: 20_000,
    max_call_duration_ms: 600_000,
    data_storage_setting: 'everything',
    post_call_analysis_data: buildPostCallAnalysisData(),
  };
}

function buildLlmSettings(params: {
  prompt: string;
  greeting: string;
  tools: unknown[];
  model: string;
}): RetellLlmPayload {
  return {
    general_prompt: params.prompt,
    general_tools: params.tools,
    begin_message: params.greeting,
    start_speaker: 'agent',
    model_config: {
      type: 'cascading',
      primary: { model: params.model },
      temperature: 0.1,
    },
  };
}

export async function provisionVoiceAgent(
  db: SupabaseClient,
  accountId: string,
  input: ProvisionVoiceInput
): Promise<ProvisionVoiceResult> {
  const existing = await getVoiceAgent(db, accountId);
  const account = await getAccount(db, accountId);

  const apiKey = clean(input.apiKey) || (existing ? safeDecrypt(existing.api_key_encrypted) : null);
  if (!apiKey) {
    throw new VoiceError('api_key_required', 'Falta la API key del servicio de voz.', 400);
  }

  const agentName = clean(input.agentName) || existing?.agent_name || 'Sofía';
  const clinicName = clean(input.clinicName) || existing?.clinic_name || account.name || 'el consultorio';
  const voiceId = clean(input.voiceId) || existing?.voice_id || 'retell-Andrea';
  const language = clean(input.language) || existing?.language || 'es-419';

  let timezone = clean(input.timezone);
  if (!timezone) {
    const { data: resource } = await db
      .from('agenda_resources')
      .select('timezone')
      .eq('account_id', accountId)
      .eq('is_active', true)
      .limit(1)
      .maybeSingle();
    timezone = (resource?.timezone as string | undefined) || 'America/Mexico_City';
  }
  if (!isValidTimeZone(timezone)) {
    throw new VoiceError('bad_timezone', 'La zona horaria no es válida (usa una IANA, por ejemplo America/Mexico_City).', 400);
  }

  const transferNumber = clean(input.transferNumber) ?? clean(existing?.transfer_number) ?? null;
  if (transferNumber && !E164_RE.test(transferNumber)) {
    throw new VoiceError('bad_transfer_number', 'El número de recepción debe estar en formato E.164 (por ejemplo +529991234567).', 400);
  }

  const customGreeting = clean(input.greeting);
  if (customGreeting && !/grab|record/i.test(customGreeting)) {
    throw new VoiceError(
      'greeting_requires_recording_notice',
      'El saludo debe avisar que la llamada está siendo grabada (LFPDPPP).',
      400
    );
  }
  const greeting = customGreeting || existing?.greeting || buildGreeting({ clinicName, agentName });
  const prompt = buildVoicePrompt({
    clinicName,
    agentName,
    timezone,
    transferEnabled: Boolean(transferNumber),
  });
  const model = clean(input.model) || 'gpt-4.1-mini';
  const baseUrl = publicBaseUrl();

  const toolsKey = await ensureToolsApiKey(db, accountId, input.userId, existing);
  const tools = buildVoiceTools({
    baseUrl,
    apiKey: toolsKey.plaintext,
    transferNumber,
  });
  const llmSettings = buildLlmSettings({ prompt, greeting, tools, model });
  const agentSettings = buildAgentSettings({
    baseUrl,
    agentName,
    voiceId,
    language,
    timezone,
    transferNumber,
  });

  let agentId = existing?.agent_id ?? null;
  let llmId = existing?.llm_id ?? null;
  let version = 0;
  let created = false;
  let updated = false;

  try {
    if (agentId) {
      // Check the agent still exists in Retell; if it was deleted, create
      // a fresh one and overwrite the stored ids afterwards.
      let baseVersion: number | null = null;
      try {
        const live = await getRetellAgent(apiKey, agentId, 'latest_published');
        baseVersion = typeof live.version === 'number' ? live.version : null;
      } catch (error) {
        if (error instanceof RetellError && error.status === 404) {
          baseVersion = null;
          agentId = null;
        } else {
          throw error;
        }
      }

      if (agentId) {
        if (!llmId) {
          throw new VoiceError(
            'llm_id_missing',
            'El agente existente no tiene llm_id guardado; no se puede actualizar con seguridad.',
            409
          );
        }
        if (baseVersion === null) {
          throw new VoiceError(
            'agent_not_published',
            'El agente de voz no tiene una versión publicada; publícalo o elimínalo antes de reintentar.',
            409
          );
        }
        const draft = await createRetellAgentVersion(apiKey, agentId, baseVersion);
        version = draft.version;
        await updateRetellAgent(apiKey, agentId, version, {
          ...agentSettings,
          response_engine: { type: 'retell-llm', llm_id: llmId },
        });
        await updateRetellLlm(apiKey, llmId, version, llmSettings);
        await publishRetellAgentVersion(apiKey, agentId, version);
        updated = true;
      }
    }

    if (!agentId) {
      const llm = await createRetellLlm(apiKey, llmSettings);
      llmId = llm.llm_id;
      version = typeof llm.version === 'number' ? llm.version : 0;
      const agent = await createRetellAgent(apiKey, {
        ...agentSettings,
        response_engine: { type: 'retell-llm', llm_id: llm.llm_id },
      });
      agentId = agent.agent_id;
      version = typeof agent.version === 'number' ? agent.version : version;
      await publishRetellAgentVersion(apiKey, agentId, version);
      created = true;
    }
  } catch (error) {
    if (error instanceof VoiceError) throw error;
    if (error instanceof RetellError) throw retellError(error);
    throw error;
  }

  const row = {
    account_id: accountId,
    provider: 'retell',
    agent_name: agentName,
    clinic_name: clinicName,
    language,
    voice_id: voiceId,
    agent_id: agentId,
    llm_id: llmId,
    transfer_number: transferNumber,
    greeting,
    api_key_encrypted: encrypt(apiKey),
    tools_api_key_id: toolsKey.id,
    tools_api_key_encrypted: toolsKey.encrypted,
    is_active: true,
    provisioned_at: new Date().toISOString(),
  };
  const { error: upsertError } = await db
    .from('voice_agents')
    .upsert(row, { onConflict: 'account_id' });
  if (upsertError) {
    throw new VoiceError('db_error', 'El servicio de voz creó el agente pero no se pudo guardar la configuración.', 500);
  }

  return {
    agentId: agentId as string,
    llmId: llmId as string,
    version,
    published: true,
    created,
    updated,
    agentName,
    clinicName,
    language,
    voiceId,
    timezone,
    phoneNumber: existing?.phone_number ?? null,
    transferNumber,
    webhookUrl: `${baseUrl}/api/voice/agent/webhook`,
  };
}

function safeDecrypt(ciphertext: string | null): string | null {
  if (!ciphertext) return null;
  try {
    return decrypt(ciphertext);
  } catch {
    return null;
  }
}
