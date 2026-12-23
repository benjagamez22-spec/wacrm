-- ============================================================
-- 041_agenda.sql — Agenda multitenant (F1)
--
-- Tablas:
--   agenda_resources : consultorio / doctor con su horario y zona
--   agenda_services  : catálogo de servicios con duración
--   agenda_blocks    : tramos cerrados (comida, vacaciones)
--   agenda_offers    : horarios que se le ofrecieron al agente
--   appointments     : la cita
--   agenda_messages  : recados tomados por voz (fuera de horario)
--
-- Reglas de integridad:
--   - Todo está scoped por account_id.
--   - Dos citas activas del mismo recurso NO pueden encimarse: lo
--     garantiza una restricción de exclusión en PostgreSQL, no solo
--     el código. `scheduled` y `rescheduled` ocupan hueco.
--   - Reagendar es una sola transacción (función RPC): cancela la
--     vieja y crea la nueva con estado `rescheduled`. Si el hueco
--     nuevo choca, el rollback deja la cita vieja intacta.
--   - Las ofertas al agente (agenda_offers) son de acceso solo
--     servidor (sin policies para authenticated); se leen con la
--     service-role key.
--
-- Idempotente: IF NOT EXISTS para tablas/índices, DROP POLICY/
-- CONSTRAINT IF EXISTS antes de recrear.
-- ============================================================

-- Necesaria para la restricción de exclusión (uuid WITH =, rango &&).
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ============================================================
-- Recursos (consultorio / doctor)
-- ============================================================
CREATE TABLE IF NOT EXISTS agenda_resources (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id     uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name           text NOT NULL,
  timezone       text NOT NULL DEFAULT 'America/Mexico_City',
  -- [{"day":1,"start":"09:00","end":"18:00"}, ...]  (0 = domingo)
  work_hours     jsonb NOT NULL DEFAULT '[]'::jsonb,
  slot_step_min  integer NOT NULL DEFAULT 30 CHECK (slot_step_min BETWEEN 5 AND 240),
  min_notice_min integer NOT NULL DEFAULT 60 CHECK (min_notice_min BETWEEN 0 AND 20160),
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, name),
  UNIQUE (account_id, id)
);

CREATE INDEX IF NOT EXISTS idx_agenda_resources_account
  ON agenda_resources (account_id) WHERE is_active;

ALTER TABLE agenda_resources ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS agenda_resources_select ON agenda_resources;
CREATE POLICY agenda_resources_select ON agenda_resources FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS agenda_resources_insert ON agenda_resources;
CREATE POLICY agenda_resources_insert ON agenda_resources FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS agenda_resources_update ON agenda_resources;
CREATE POLICY agenda_resources_update ON agenda_resources FOR UPDATE
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS agenda_resources_delete ON agenda_resources;
CREATE POLICY agenda_resources_delete ON agenda_resources FOR DELETE
  USING (is_account_member(account_id, 'admin'));

-- ============================================================
-- Servicios (catálogo con duración)
-- ============================================================
CREATE TABLE IF NOT EXISTS agenda_services (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name          text NOT NULL,
  duration_min  integer NOT NULL CHECK (duration_min BETWEEN 5 AND 480),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, name)
);

CREATE INDEX IF NOT EXISTS idx_agenda_services_account
  ON agenda_services (account_id) WHERE is_active;

ALTER TABLE agenda_services ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS agenda_services_select ON agenda_services;
CREATE POLICY agenda_services_select ON agenda_services FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS agenda_services_insert ON agenda_services;
CREATE POLICY agenda_services_insert ON agenda_services FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS agenda_services_update ON agenda_services;
CREATE POLICY agenda_services_update ON agenda_services FOR UPDATE
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS agenda_services_delete ON agenda_services;
CREATE POLICY agenda_services_delete ON agenda_services FOR DELETE
  USING (is_account_member(account_id, 'admin'));

-- ============================================================
-- Bloqueos de agenda
-- ============================================================
CREATE TABLE IF NOT EXISTS agenda_blocks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  resource_id uuid NOT NULL,
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  reason      text,
  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agenda_blocks_span CHECK (ends_at > starts_at),
  CONSTRAINT agenda_blocks_resource_fk
    FOREIGN KEY (account_id, resource_id)
    REFERENCES agenda_resources (account_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_agenda_blocks_account_time
  ON agenda_blocks (account_id, starts_at);

ALTER TABLE agenda_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS agenda_blocks_select ON agenda_blocks;
CREATE POLICY agenda_blocks_select ON agenda_blocks FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS agenda_blocks_insert ON agenda_blocks;
CREATE POLICY agenda_blocks_insert ON agenda_blocks FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS agenda_blocks_update ON agenda_blocks;
CREATE POLICY agenda_blocks_update ON agenda_blocks FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS agenda_blocks_delete ON agenda_blocks;
CREATE POLICY agenda_blocks_delete ON agenda_blocks FOR DELETE
  USING (is_account_member(account_id, 'agent'));

-- ============================================================
-- Horarios ofrecidos al agente
-- ============================================================
CREATE TABLE IF NOT EXISTS agenda_offers (
  offer_id     uuid NOT NULL,
  account_id   uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  resource_id  uuid NOT NULL,
  service      text NOT NULL,
  duration_min integer NOT NULL CHECK (duration_min BETWEEN 5 AND 480),
  starts_at    timestamptz NOT NULL,
  ends_at      timestamptz NOT NULL,
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (offer_id, starts_at),
  CONSTRAINT agenda_offers_span CHECK (ends_at > starts_at),
  CONSTRAINT agenda_offers_resource_fk
    FOREIGN KEY (account_id, resource_id)
    REFERENCES agenda_resources (account_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_agenda_offers_account_expiry
  ON agenda_offers (account_id, expires_at);

ALTER TABLE agenda_offers ENABLE ROW LEVEL SECURITY;
-- Sin policies: solo la service-role (endpoints/agente) lee y escribe.
REVOKE ALL ON agenda_offers FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON agenda_offers TO service_role;

-- ============================================================
-- Citas
-- ============================================================
CREATE TABLE IF NOT EXISTS appointments (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id           uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  resource_id          uuid NOT NULL,
  contact_id           uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  conversation_id      uuid REFERENCES conversations(id) ON DELETE SET NULL,
  service              text NOT NULL,
  starts_at            timestamptz NOT NULL,
  ends_at              timestamptz NOT NULL,
  status               text NOT NULL DEFAULT 'scheduled'
                         CHECK (status IN ('scheduled','rescheduled','cancelled','completed','no_show')),
  notes                text,
  created_by           text NOT NULL DEFAULT 'agent'
                         CHECK (created_by IN ('agent','operator','voice')),
  google_event_id      text,
  google_sync_pending  boolean NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appointments_span CHECK (ends_at > starts_at),
  CONSTRAINT appointments_resource_fk
    FOREIGN KEY (account_id, resource_id)
    REFERENCES agenda_resources (account_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_appointments_account_time
  ON appointments (account_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_appointments_contact_time
  ON appointments (contact_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_appointments_resource_time
  ON appointments (resource_id, starts_at);

-- La última palabra contra traslapes y carreras: base de datos.
ALTER TABLE appointments DROP CONSTRAINT IF EXISTS ex_appointments_no_overlap;
ALTER TABLE appointments
  ADD CONSTRAINT ex_appointments_no_overlap
  EXCLUDE USING gist (
    resource_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  )
  WHERE (status IN ('scheduled', 'rescheduled'));

ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS appointments_select ON appointments;
CREATE POLICY appointments_select ON appointments FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS appointments_insert ON appointments;
CREATE POLICY appointments_insert ON appointments FOR INSERT
  WITH CHECK (
    is_account_member(account_id, 'agent')
    AND EXISTS (
      SELECT 1 FROM contacts c
       WHERE c.id = contact_id AND c.account_id = appointments.account_id
    )
  );

DROP POLICY IF EXISTS appointments_update ON appointments;
CREATE POLICY appointments_update ON appointments FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

-- ============================================================
-- Recados (voz fuera de horario / solicitudes de devolución)
-- ============================================================
CREATE TABLE IF NOT EXISTS agenda_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id  uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  resource_id uuid,
  text        text NOT NULL,
  created_by  text NOT NULL DEFAULT 'agent'
                CHECK (created_by IN ('agent','operator','voice')),
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agenda_messages_account_time
  ON agenda_messages (account_id, created_at);

ALTER TABLE agenda_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS agenda_messages_select ON agenda_messages;
CREATE POLICY agenda_messages_select ON agenda_messages FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS agenda_messages_insert ON agenda_messages;
CREATE POLICY agenda_messages_insert ON agenda_messages FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS agenda_messages_update ON agenda_messages;
CREATE POLICY agenda_messages_update ON agenda_messages FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS agenda_messages_delete ON agenda_messages;
CREATE POLICY agenda_messages_delete ON agenda_messages FOR DELETE
  USING (is_account_member(account_id, 'agent'));

-- ============================================================
-- Triggers de updated_at (reutiliza la función de 001)
-- ============================================================
DROP TRIGGER IF EXISTS set_updated_at ON agenda_resources;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON agenda_resources
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS set_updated_at ON agenda_services;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON agenda_services
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS set_updated_at ON appointments;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON appointments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================
-- RPC · reagendar de forma atómica
--
-- Cancela la cita vieja y crea la nueva en la misma transacción.
-- La validación de horario ofrecido / libre se hace antes, en
-- TypeScript; aquí la restricción de exclusión es la última palabra.
-- Devuelve la cita NUEVA (estado rescheduled).
-- ============================================================
CREATE OR REPLACE FUNCTION public.agenda_reschedule_appointment(
  p_account_id uuid,
  p_appointment_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_created_by text DEFAULT 'agent'
) RETURNS public.appointments
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_old public.appointments;
  v_new public.appointments;
BEGIN
  SELECT * INTO v_old
    FROM public.appointments
   WHERE id = p_appointment_id
     AND account_id = p_account_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'appointment_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_old.status NOT IN ('scheduled', 'rescheduled') THEN
    RAISE EXCEPTION 'appointment_not_active' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.appointments
     SET status = 'cancelled',
         google_sync_pending = google_sync_pending OR (google_event_id IS NOT NULL)
   WHERE id = v_old.id;

  INSERT INTO public.appointments (
    account_id, resource_id, contact_id, conversation_id, service,
    starts_at, ends_at, status, notes, created_by, google_sync_pending
  ) VALUES (
    v_old.account_id, v_old.resource_id, v_old.contact_id, v_old.conversation_id, v_old.service,
    p_starts_at, p_ends_at, 'rescheduled', v_old.notes, p_created_by, false
  )
  RETURNING * INTO v_new;

  RETURN v_new;
END;
$$;

REVOKE ALL ON FUNCTION public.agenda_reschedule_appointment(uuid, uuid, timestamptz, timestamptz, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.agenda_reschedule_appointment(uuid, uuid, timestamptz, timestamptz, text)
  TO authenticated, service_role;

-- ============================================================
-- Permisos de tabla (las policies deciden qué filas ve cada rol)
-- ============================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON
  agenda_resources, agenda_services, agenda_blocks, appointments, agenda_messages
  TO authenticated, service_role;
