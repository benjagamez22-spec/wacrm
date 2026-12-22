-- ============================================================
-- 040_zernio_cuenta_conversacion.sql — Cuenta de Zernio por conversación
--
-- Cuarta migración. El envío saliente de Zernio exige `accountId` en el
-- cuerpo del POST y ese id **no** es el del perfil: es el de la cuenta
-- conectada (la cuenta de Instagram, la página de Facebook, el número de
-- WhatsApp). Un perfil agrupa varias cuentas, así que el perfil no sirve
-- para responder: hay que saber por cuál de ellas entró el hilo.
--
-- Design notes
--   - Se guarda en la conversación, no en la cuenta de wacrm, porque una
--     misma cuenta de wacrm puede tener Instagram y Facebook, y cada una
--     es una cuenta distinta en Zernio.
--   - NULLABLE: las conversaciones nativas de WhatsApp no lo tienen.
--   - Sin índice único: nada impide que dos conversaciones del mismo
--     cliente salgan por la misma cuenta de Zernio —de hecho es lo
--     normal—, así que la unicidad sería un error.
--
-- Idempotente — safe to run multiple times.
-- ============================================================

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS zernio_account_id TEXT;

COMMENT ON COLUMN conversations.zernio_account_id IS
  'Id de la cuenta conectada de Zernio (no del perfil). Necesario para responder: el POST de envío lo exige en el cuerpo.';

DO $$
DECLARE
  existe INTEGER;
BEGIN
  SELECT COUNT(*) INTO existe
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'conversations'
    AND column_name = 'zernio_account_id';

  IF existe <> 1 THEN
    RAISE EXCEPTION '040 incompleta: conversations.zernio_account_id no existe.';
  END IF;

  RAISE NOTICE '040_zernio_cuenta_conversacion aplicada.';
END $$;
