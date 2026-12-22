-- ============================================================
-- 037_zernio_canal.sql — Canal por conversación y mapeo de IDs
--
-- Primera de tres migraciones para conectar Zernio (ver
-- D:\737 agency\737-crm\PLAN-ADAPTADOR-ZERNIO.md). Esta solo abre
-- el modelo de datos; no toca ninguna ruta ni servicio.
--
-- Design notes
--   - `conversations.channel` distingue de qué red viene el hilo.
--     Es TEXTO LIBRE a propósito, nunca un enum de Postgres: con un
--     enum, cada canal nuevo (Telegram, X, Bluesky…) exigiría una
--     migración. Zernio entrega 12 plataformas de mensajes y la
--     lista puede crecer; el catálogo de canales válidos vive en la
--     capa de aplicación, no en el esquema.
--   - Default 'whatsapp' porque todas las filas existentes son de
--     WhatsApp; así la migración no requiere backfill.
--   - `external_conversation_id` guarda el id de Zernio. No puede
--     vivir en `id` porque `id` es UUID y el de Zernio es un ObjectId
--     de 24 caracteres hex. Son espacios de nombres distintos y se
--     mapean, no se sustituyen.
--   - El índice único es PARCIAL (`WHERE external_conversation_id IS
--     NOT NULL`): las conversaciones nativas de WhatsApp no tienen id
--     externo de Zernio y no deben colisionar entre sí por nulos.
--
-- Lo que esta migración NO hace, y por qué
--   - **No añade `messages.channel`.** El canal vive en la
--     conversación y una conversación pertenece a un solo canal.
--     Duplicarlo en cada mensaje crearía una columna que puede
--     desincronizarse del padre sin que nada lo detecte. Para
--     filtrar mensajes por canal se une con `conversations`, que ya
--     está indexada.
--   - **No toca `contacts`.** El teléfono obligatorio y la unicidad
--     por canal van en la 038.
--   - **No añade RLS.** Son columnas en tablas existentes; las
--     políticas de 017 (`is_account_member`) siguen cubriéndolas.
--
-- Idempotente — safe to run multiple times. Columnas con
-- `IF NOT EXISTS`; el índice único se protege con una comprobación
-- previa que falla con un mensaje legible en vez de reventar a
-- medias (mismo trato que 013 con whatsapp_config.phone_number_id).
-- ============================================================

-- ============================================================
-- 1) CANAL EN LA CONVERSACIÓN
-- ============================================================

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp';

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS external_conversation_id TEXT;

COMMENT ON COLUMN conversations.channel IS
  'Canal de origen del hilo: whatsapp, instagram, facebook, tiktok… Texto libre; el catálogo vive en la app.';
COMMENT ON COLUMN conversations.external_conversation_id IS
  'Id de la conversación en Zernio. El id propio sigue siendo el UUID de wacrm.';

-- Filtro de la bandeja: "todas las conversaciones de esta cuenta en este canal".
CREATE INDEX IF NOT EXISTS idx_conversations_account_channel
  ON conversations (account_id, channel);

-- ============================================================
-- 2) UNICIDAD DEL MAPEO EXTERNO
--
-- Una cuenta no puede tener dos conversaciones apuntando al mismo
-- hilo de Zernio. Es lo que impide que una reentrega del webhook
-- cree un hilo paralelo en vez de anexar el mensaje.
-- ============================================================

DO $$
DECLARE
  dupes INTEGER;
BEGIN
  SELECT COUNT(*) INTO dupes
  FROM (
    SELECT account_id, channel, external_conversation_id
    FROM conversations
    WHERE external_conversation_id IS NOT NULL
    GROUP BY account_id, channel, external_conversation_id
    HAVING COUNT(*) > 1
  ) d;

  IF dupes > 0 THEN
    RAISE EXCEPTION E'No se puede crear UNIQUE(account_id, channel, external_conversation_id): % par(es) duplicado(s).\nResuelve los duplicados antes de volver a correr esta migración.', dupes;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_account_channel_external
  ON conversations (account_id, channel, external_conversation_id)
  WHERE external_conversation_id IS NOT NULL;

-- ============================================================
-- 3) UNICIDAD DEL MENSAJE DENTRO DEL HILO
--
-- Zernio entrega al-menos-una-vez y reintenta hasta 7 veces. El id
-- de mensaje de Zernio (no el de la plataforma) se mantiene estable
-- entre reentregas, así que es la llave natural para colapsarlas.
--
-- Sin esta restricción, la deduplicación quedaría solo en la
-- aplicación, donde dos entregas simultáneas pueden pasar las dos
-- por el mismo `SELECT` antes de que ninguna haga `INSERT`.
--
-- `messages.message_id` ya existe desde 001 y hoy guarda el wamid de
-- WhatsApp. Para WhatsApp Zernio también entrega un id estable, así
-- que la columna sirve para los dos caminos.
-- ============================================================

DO $$
DECLARE
  dupes INTEGER;
BEGIN
  SELECT COUNT(*) INTO dupes
  FROM (
    SELECT conversation_id, message_id
    FROM messages
    WHERE message_id IS NOT NULL
    GROUP BY conversation_id, message_id
    HAVING COUNT(*) > 1
  ) d;

  IF dupes > 0 THEN
    RAISE EXCEPTION E'No se puede crear UNIQUE(conversation_id, message_id): % par(es) duplicado(s) en messages.\nResuelve los duplicados antes de volver a correr esta migración.', dupes;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_conversation_message
  ON messages (conversation_id, message_id)
  WHERE message_id IS NOT NULL;

-- ============================================================
-- 4) COMPROBACIÓN FINAL
-- ============================================================

DO $$
DECLARE
  cols INTEGER;
  idxs INTEGER;
BEGIN
  SELECT COUNT(*) INTO cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'conversations'
    AND column_name IN ('channel', 'external_conversation_id');

  SELECT COUNT(*) INTO idxs
  FROM pg_indexes
  WHERE schemaname = 'public'
    AND indexname IN (
      'idx_conversations_account_channel',
      'idx_conversations_account_channel_external',
      'idx_messages_conversation_message'
    );

  IF cols <> 2 OR idxs <> 3 THEN
    RAISE EXCEPTION '037 incompleta: % de 2 columnas y % de 3 índices.', cols, idxs;
  END IF;

  RAISE NOTICE '037_zernio_canal aplicada: 2 columnas y 3 índices.';
END $$;
