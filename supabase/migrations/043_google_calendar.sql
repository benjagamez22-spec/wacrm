-- ============================================================
-- 043_google_calendar.sql — F3: Google Calendar por cuenta
--
-- El CRM sigue siendo la fuente de verdad de las citas. Google
-- Calendar recibe una copia de cada cita y sus cambios vuelven:
--   * cita de wacrm -> evento en Google (id determinista por cita)
--   * evento de Google que corresponde a una cita -> actualiza/ cancela
--   * evento externo de Google -> bloqueo de agenda (no cita)
--
-- La conexión OAuth (refresh token cifrado) es una por cuenta y solo
-- la usa el servidor con service_role; el dashboard la consulta a
-- través de la API. No se concede SELECT directo a authenticated.
-- ============================================================

CREATE TABLE IF NOT EXISTS google_calendar_connections (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id            uuid NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  google_email          text,
  calendar_id           text NOT NULL DEFAULT 'primary',
  calendar_summary      text,
  credentials_encrypted text NOT NULL,
  scope                 text,
  sync_token            text,
  is_active             boolean NOT NULL DEFAULT true,
  last_sync_at          timestamptz,
  last_error            text,
  connected_by          uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_google_calendar_connections_account
  ON google_calendar_connections (account_id);

ALTER TABLE google_calendar_connections ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON google_calendar_connections FROM anon, authenticated;
GRANT ALL ON google_calendar_connections TO service_role;

DROP TRIGGER IF EXISTS set_updated_at ON google_calendar_connections;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON google_calendar_connections
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Agenda: los eventos externos de Google se guardan como bloqueos.
-- google_event_id no nulo distingue un bloqueo importado de uno manual.
ALTER TABLE agenda_blocks ADD COLUMN IF NOT EXISTS google_event_id text;
ALTER TABLE agenda_blocks ADD COLUMN IF NOT EXISTS google_calendar_id text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_agenda_blocks_google_event
  ON agenda_blocks (account_id, google_event_id)
  WHERE google_event_id IS NOT NULL;

-- Acelera la conciliación cita <-> evento al hacer la sincronización.
CREATE INDEX IF NOT EXISTS idx_appointments_google_event
  ON appointments (account_id, google_event_id)
  WHERE google_event_id IS NOT NULL;
