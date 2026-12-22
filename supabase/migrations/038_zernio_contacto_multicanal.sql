-- ============================================================
-- 038_zernio_contacto_multicanal.sql — Contactos sin teléfono
--
-- Segunda de tres. wacrm nació para WhatsApp, donde todo contacto
-- tiene número. En Instagram, Messenger o TikTok no existe: el
-- contacto es un IGSID, un PSID o un usuario. Esta migración quita
-- esa suposición del esquema.
--
-- Design notes
--   - `contacts.phone` pasa a NULLABLE. Un contacto de Instagram no
--     tiene teléfono, y punto; inventar uno falso contaminaría la
--     columna y rompería la deduplicación de WhatsApp.
--   - **No hay que tocar el índice único de teléfono.** El que creó
--     la 022 es PARCIAL:
--         UNIQUE (account_id, phone_normalized) WHERE phone_normalized <> ''
--     y `phone_normalized` es una columna generada a partir de
--     `phone`. Con `phone` en NULL, `phone_normalized` queda NULL y
--     `NULL <> ''` no es verdadero, así que la fila queda fuera del
--     índice. Varios contactos con teléfono NULL conviven sin chocar.
--     Es el detalle que hace que aflojar el NOT NULL sea seguro y no
--     requiera recrear nada.
--   - `channel` es TEXTO LIBRE, igual que en `conversations`, por la
--     misma razón: un canal nuevo no debe pedir una migración.
--   - `external_contact_id` guarda el id del contacto en Zernio. Es
--     distinto del id de la plataforma (`sender.id`, que es el IGSID
--     o el PSID): Zernio mantiene su propio registro de contactos y
--     ese es el que hay que mapear.
--   - `username` se guarda aparte porque **no** es identificador
--     estable —el usuario lo cambia— pero sí es lo que se muestra en
--     la bandeja.
--
-- Lo que esta migración NO hace, y por qué
--   - **No añade un CHECK de "teléfono o id externo".** Sería buena
--     higiene, pero cambiaría el comportamiento de las escrituras
--     actuales: cualquier flujo que hoy cree un contacto solo con
--     nombre empezaría a fallar. Se puede añadir más adelante con
--     NOT VALID, cuando el adaptador ya escriba siempre el id
--     externo y sepamos que ninguna ruta queda huérfana.
--   - **No reescribe datos.** No hay backfill: los contactos
--     existentes ya tienen teléfono y su canal por defecto es
--     `whatsapp`, que es la verdad.
--
-- Idempotente — safe to run multiple times. La guarda de duplicados
-- falla con un mensaje legible antes de crear el índice único.
-- ============================================================

-- ============================================================
-- 1) EL TELÉFONO DEJA DE SER OBLIGATORIO
-- ============================================================

ALTER TABLE contacts ALTER COLUMN phone DROP NOT NULL;

-- ============================================================
-- 2) CANAL E IDENTIDAD EXTERNA
-- ============================================================

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp';

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS external_contact_id TEXT;

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS username TEXT;

COMMENT ON COLUMN contacts.channel IS
  'Canal por el que nació el contacto: whatsapp, instagram, facebook, tiktok… Texto libre.';
COMMENT ON COLUMN contacts.external_contact_id IS
  'Id del contacto en Zernio. Distinto del id de la plataforma (IGSID/PSID).';
COMMENT ON COLUMN contacts.username IS
  'Usuario mostrado en la bandeja (@algo). No es identificador estable: el usuario lo cambia.';

-- ============================================================
-- 3) UNICIDAD DE LA IDENTIDAD EXTERNA
--
-- Un contacto por (cuenta, canal, id externo). Es lo que impide que
-- cada mensaje de la misma persona cree un contacto nuevo.
-- ============================================================

DO $$
DECLARE
  dupes INTEGER;
BEGIN
  SELECT COUNT(*) INTO dupes
  FROM (
    SELECT account_id, channel, external_contact_id
    FROM contacts
    WHERE external_contact_id IS NOT NULL
    GROUP BY account_id, channel, external_contact_id
    HAVING COUNT(*) > 1
  ) d;

  IF dupes > 0 THEN
    RAISE EXCEPTION E'No se puede crear UNIQUE(account_id, channel, external_contact_id): % par(es) duplicado(s).\nResuélvelos antes de volver a correr esta migración.', dupes;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_account_channel_external
  ON contacts (account_id, channel, external_contact_id)
  WHERE external_contact_id IS NOT NULL;

-- Filtro y agrupación por canal en la bandeja y en los reportes.
CREATE INDEX IF NOT EXISTS idx_contacts_account_channel
  ON contacts (account_id, channel);

-- ============================================================
-- 4) COMPROBACIÓN FINAL
-- ============================================================

DO $$
DECLARE
  cols     INTEGER;
  nullable TEXT;
  idxs     INTEGER;
BEGIN
  SELECT COUNT(*) INTO cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'contacts'
    AND column_name IN ('channel', 'external_contact_id', 'username');

  SELECT is_nullable INTO nullable
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'phone';

  SELECT COUNT(*) INTO idxs
  FROM pg_indexes
  WHERE schemaname = 'public'
    AND indexname IN ('idx_contacts_account_channel_external', 'idx_contacts_account_channel');

  IF cols <> 3 OR nullable <> 'YES' OR idxs <> 2 THEN
    RAISE EXCEPTION '038 incompleta: % de 3 columnas, phone nullable=%, % de 2 índices.', cols, nullable, idxs;
  END IF;

  RAISE NOTICE '038_zernio_contacto_multicanal aplicada: phone nullable, 3 columnas, 2 índices.';
END $$;
