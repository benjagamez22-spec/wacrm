-- ============================================================
-- 039_zernio_idempotencia_y_perfil.sql — Perfil por cuenta y
-- deduplicación de entregas
--
-- Tercera de tres. Cierra el modelo de datos que necesita el
-- adaptador: saber a qué cuenta de wacrm pertenece un evento, y no
-- procesar dos veces la misma entrega.
--
-- Design notes
--   - `accounts.zernio_profile_id` es la decisión D-002: un perfil de
--     Zernio es un cliente, y un cliente es una cuenta de wacrm. La
--     relación es uno a uno, así que una columna con índice único
--     resuelve el ruteo del webhook en una sola consulta, sin join.
--   - Es NULLABLE a propósito: las cuentas que no usan Zernio (o las
--     que aún no se han vinculado) no tienen perfil. El índice es
--     parcial para que muchos NULL convivan.
--   - **`externalId` de Zernio no es obligatorio para rutear.** El
--     webhook siempre trae `profiles[0].id`, que es este mismo id.
--     `externalId` solo lo hace más cómodo y permite recuperar el
--     perfil sin guardarlo. Verificado en vivo el 2026-10-21.
--   - `zernio_eventos` es la garantía de idempotencia. Zernio entrega
--     **al-menos-una-vez** y reintenta hasta 7 veces con backoff de
--     hasta 24 h; su panel también permite reenviar a mano. Insertar
--     el id del evento antes de procesar y dejar que la PK rechace el
--     duplicado es más seguro que comprobar con un SELECT, porque dos
--     entregas simultáneas pueden pasar las dos por el mismo SELECT
--     antes de que ninguna haya insertado.
--   - El id que se guarda es el del EVENTO (`payload.id`, también en
--     `X-Zernio-Event-Id`), no el del mensaje. Son dos deduplicaciones
--     distintas: el evento evita reprocesar la misma entrega; el
--     mensaje (índice de la 037) evita duplicar el mensaje si llega en
--     dos eventos diferentes.
--
-- RLS
--   `zernio_eventos` es plomería interna, no datos de negocio. Se deja
--   con RLS activado y **sin políticas**, de modo que solo el
--   service-role (que las salta por diseño) puede leerla o escribirla.
--   Ningún miembro de una cuenta debe ver los ids de eventos de otra.
--
-- Idempotente — safe to run multiple times.
-- ============================================================

-- ============================================================
-- 1) PERFIL DE ZERNIO POR CUENTA
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS zernio_profile_id TEXT;

COMMENT ON COLUMN accounts.zernio_profile_id IS
  'Id del perfil de Zernio que corresponde a esta cuenta. Un perfil = un cliente. NULL si no usa Zernio.';

DO $$
DECLARE
  dupes INTEGER;
BEGIN
  SELECT COUNT(*) INTO dupes
  FROM (
    SELECT zernio_profile_id
    FROM accounts
    WHERE zernio_profile_id IS NOT NULL
    GROUP BY zernio_profile_id
    HAVING COUNT(*) > 1
  ) d;

  IF dupes > 0 THEN
    RAISE EXCEPTION E'No se puede crear UNIQUE(zernio_profile_id) en accounts: % perfil(es) asignado(s) a más de una cuenta.\nUn perfil de Zernio pertenece a una sola cuenta.', dupes;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_zernio_profile
  ON accounts (zernio_profile_id)
  WHERE zernio_profile_id IS NOT NULL;

-- ============================================================
-- 2) REGISTRO DE EVENTOS PROCESADOS
-- ============================================================

CREATE TABLE IF NOT EXISTS zernio_eventos (
  event_id    TEXT PRIMARY KEY,
  tipo        TEXT NOT NULL,
  recibido_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE zernio_eventos IS
  'Ids de entregas de Zernio ya recibidas. PK = deduplicación de la entrega al-menos-una-vez.';

-- Para poder podar la tabla por antigüedad sin escanear entera.
CREATE INDEX IF NOT EXISTS idx_zernio_eventos_recibido
  ON zernio_eventos (recibido_en);

ALTER TABLE zernio_eventos ENABLE ROW LEVEL SECURITY;
-- Sin políticas a propósito: solo el service-role accede (salta RLS por diseño).

-- ============================================================
-- 3) COMPROBACIÓN FINAL
-- ============================================================

DO $$
DECLARE
  col_exists  INTEGER;
  idx_exists  INTEGER;
  tabla       INTEGER;
  rls         BOOLEAN;
BEGIN
  SELECT COUNT(*) INTO col_exists
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'accounts'
    AND column_name = 'zernio_profile_id';

  SELECT COUNT(*) INTO idx_exists
  FROM pg_indexes
  WHERE schemaname = 'public' AND indexname = 'idx_accounts_zernio_profile';

  SELECT COUNT(*) INTO tabla
  FROM information_schema.tables
  WHERE table_schema = 'public' AND table_name = 'zernio_eventos';

  SELECT relrowsecurity INTO rls
  FROM pg_class
  WHERE oid = 'public.zernio_eventos'::regclass;

  IF col_exists <> 1 OR idx_exists <> 1 OR tabla <> 1 OR rls IS NOT TRUE THEN
    RAISE EXCEPTION '039 incompleta: columna=%, índice=%, tabla=%, rls=%.',
      col_exists, idx_exists, tabla, rls;
  END IF;

  RAISE NOTICE '039_zernio_idempotencia_y_perfil aplicada: perfil por cuenta, tabla de eventos con RLS.';
END $$;

-- Nota de mantenimiento: la tabla crece con cada entrega. Una poda
-- periódica basta, por ejemplo desde un cron diario:
--   DELETE FROM zernio_eventos WHERE recibido_en < NOW() - INTERVAL '7 days';
-- Siete días cubre de sobra el backoff máximo de Zernio (24 h).
