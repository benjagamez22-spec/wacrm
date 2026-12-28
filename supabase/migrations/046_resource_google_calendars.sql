-- ============================================================
-- 046_resource_google_calendars.sql
--
-- Un recurso (consultorio/doctor) puede sincronizar sus citas a un
-- calendario específico de la cuenta de Google conectada. Si no tiene
-- calendario propio, usa el calendario predeterminado de la cuenta.
--
-- Reglas:
--   - El calendario del recurso no puede ser el predeterminado de la
--     conexión activa.
--   - Un calendario específico solo puede asignarse a un recurso.
--   - Cambiar el calendario de un recurso marca sus citas activas
--     futuras como pendientes de sincronizar y borra sus bloqueos
--     importados del calendario anterior.
--   - Los bloqueos importados pasan a ser únicos por recurso+evento,
--     para que dos recursos puedan compartir el calendario
--     predeterminado sin pisarse (la UI permite esa convivencia).
-- ============================================================

ALTER TABLE agenda_resources
  ADD COLUMN IF NOT EXISTS google_calendar_id text;

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS google_calendar_id text;

-- Las citas que ya existían en Google viven en el calendario
-- predeterminado de la conexión actual.
UPDATE appointments a
   SET google_calendar_id = c.calendar_id
  FROM google_calendar_connections c
 WHERE a.account_id = c.account_id
   AND a.google_calendar_id IS NULL
   AND a.google_event_id IS NOT NULL;

-- Un mismo evento externo puede bloquear a varios recursos si comparten
-- el calendario predeterminado. La unicidad debe ser por recurso.
DROP INDEX IF EXISTS idx_agenda_blocks_google_event;
CREATE UNIQUE INDEX IF NOT EXISTS idx_agenda_blocks_google_event_resource
  ON agenda_blocks (account_id, resource_id, google_event_id)
  WHERE google_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_appointments_google_calendar
  ON appointments (account_id, google_calendar_id)
  WHERE google_calendar_id IS NOT NULL;

-- ------------------------------------------------------------
-- Validación del calendario de un recurso
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION agenda_resource_google_calendar_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.google_calendar_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM google_calendar_connections c
     WHERE c.account_id = NEW.account_id
       AND c.is_active
       AND c.calendar_id = NEW.google_calendar_id
  ) THEN
    RAISE EXCEPTION 'resource_calendar_is_default'
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM agenda_resources r
     WHERE r.account_id = NEW.account_id
       AND r.google_calendar_id = NEW.google_calendar_id
       AND r.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'resource_calendar_in_use'
      USING ERRCODE = '23505';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_agenda_resources_google_calendar_guard
  ON agenda_resources;
CREATE TRIGGER trg_agenda_resources_google_calendar_guard
  BEFORE INSERT OR UPDATE OF google_calendar_id ON agenda_resources
  FOR EACH ROW EXECUTE FUNCTION agenda_resource_google_calendar_guard();

-- ------------------------------------------------------------
-- Efectos al cambiar el calendario de un recurso
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION agenda_resource_google_calendar_changed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.google_calendar_id IS DISTINCT FROM OLD.google_calendar_id THEN
    UPDATE appointments
       SET google_sync_pending = true
     WHERE account_id = NEW.account_id
       AND resource_id = NEW.id
       AND status IN ('scheduled', 'rescheduled')
       AND starts_at >= now() - interval '1 hour';

    DELETE FROM agenda_blocks
     WHERE account_id = NEW.account_id
       AND resource_id = NEW.id
       AND google_event_id IS NOT NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_agenda_resources_google_calendar_changed
  ON agenda_resources;
CREATE TRIGGER trg_agenda_resources_google_calendar_changed
  AFTER UPDATE OF google_calendar_id ON agenda_resources
  FOR EACH ROW EXECUTE FUNCTION agenda_resource_google_calendar_changed();

-- ------------------------------------------------------------
-- No permitir que el calendario predeterminado de la conexión
-- pise un calendario ya asignado a un recurso. El código de cambio
-- de calendario también lo valida para dar un error claro.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION google_calendar_connection_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.calendar_id IS DISTINCT FROM OLD.calendar_id
     AND EXISTS (
       SELECT 1
         FROM agenda_resources r
        WHERE r.account_id = NEW.account_id
          AND r.google_calendar_id = NEW.calendar_id
     ) THEN
    RAISE EXCEPTION 'calendar_assigned_to_resource'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_google_calendar_connections_guard
  ON google_calendar_connections;
CREATE TRIGGER trg_google_calendar_connections_guard
  BEFORE UPDATE OF calendar_id ON google_calendar_connections
  FOR EACH ROW EXECUTE FUNCTION google_calendar_connection_guard();
