-- ============================================================
-- 042_voice_retell.sql — Voz con Retell (F2)
--
-- Diseño (D-016): la voz vive en Retell; wacrm expone las herramientas
-- HTTP de agenda y conocimiento y recibe el resultado de la llamada.
--
-- Tablas:
--   voice_agents : configuración por cuenta (agente de Retell, llave
--                  cifrada, número, datos del negocio). Una cuenta =
--                  un agente en Retell.
--   voice_calls  : una fila por llamada (call_id de Retell). Es la
--                  bitácora y la garantía de idempotencia de los
--                  webhooks call_ended / call_analyzed.
--
-- Seguridad:
--   - La API key de Retell se guarda cifrada con AES-256-GCM (la
--     misma función del resto de wacrm: ENCRYPTION_KEY).
--   - La llave de API de wacrm que usan las herramientas se guarda
--     cifrada y su hash vive en api_keys; el agente la lleva en el
--     header Authorization de cada custom function.
--   - voice_calls la escribe solo el webhook (service-role); los
--     miembros de la cuenta pueden leerla.
--
-- Idempotente: IF NOT EXISTS, DROP POLICY IF EXISTS, DROP TRIGGER.
-- ============================================================

CREATE TABLE IF NOT EXISTS voice_agents (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id               uuid NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  provider                 text NOT NULL DEFAULT 'retell' CHECK (provider IN ('retell')),
  agent_name               text,
  clinic_name              text,
  language                 text NOT NULL DEFAULT 'es-419',
  voice_id                 text,
  agent_id                 text UNIQUE,
  llm_id                   text,
  phone_number             text,
  transfer_number          text,
  greeting                 text,
  api_key_encrypted        text NOT NULL,
  tools_api_key_id         uuid REFERENCES api_keys(id) ON DELETE SET NULL,
  tools_api_key_encrypted  text,
  is_active                boolean NOT NULL DEFAULT true,
  provisioned_at           timestamptz,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_voice_agents_account ON voice_agents (account_id);

ALTER TABLE voice_agents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS voice_agents_select ON voice_agents;
CREATE POLICY voice_agents_select ON voice_agents FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS voice_agents_insert ON voice_agents;
CREATE POLICY voice_agents_insert ON voice_agents FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS voice_agents_update ON voice_agents;
CREATE POLICY voice_agents_update ON voice_agents FOR UPDATE
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS voice_agents_delete ON voice_agents;
CREATE POLICY voice_agents_delete ON voice_agents FOR DELETE
  USING (is_account_member(account_id, 'admin'));

CREATE TABLE IF NOT EXISTS voice_calls (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id           uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  call_id              text NOT NULL UNIQUE,
  agent_id             text,
  direction            text,
  from_number          text,
  to_number            text,
  contact_id           uuid REFERENCES contacts(id) ON DELETE SET NULL,
  conversation_id      uuid REFERENCES conversations(id) ON DELETE SET NULL,
  status               text,
  disconnection_reason text,
  started_at           timestamptz,
  ended_at             timestamptz,
  duration_seconds     integer,
  transcript           text,
  transcript_object    jsonb,
  summary              text,
  call_analysis        jsonb,
  recording_url        text,
  transcript_saved_at  timestamptz,
  summary_saved_at     timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_voice_calls_account_time
  ON voice_calls (account_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_voice_calls_conversation
  ON voice_calls (conversation_id);

ALTER TABLE voice_calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS voice_calls_select ON voice_calls;
CREATE POLICY voice_calls_select ON voice_calls FOR SELECT
  USING (is_account_member(account_id));

-- Escritura solo service-role (webhook Retell). authenticated no tiene INSERT/UPDATE.
REVOKE INSERT, UPDATE, DELETE ON voice_calls FROM anon, authenticated;
GRANT SELECT ON voice_calls TO authenticated;
GRANT ALL ON voice_calls TO service_role;

REVOKE ALL ON voice_agents FROM anon;
REVOKE ALL ON voice_calls FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON voice_agents TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON voice_agents TO service_role;

DROP TRIGGER IF EXISTS set_updated_at ON voice_agents;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON voice_agents
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS set_updated_at ON voice_calls;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON voice_calls
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
