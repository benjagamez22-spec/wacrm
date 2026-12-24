# Localización de la interfaz

## Locale activo

- `NEXT_PUBLIC_APP_LOCALE=es` en `.env.local` y en Coolify (app `wacrm`).
- La variable se lee en `src/i18n/request.ts`. Es de build: cambiarla exige redeploy.
- `<html lang="es">` y `NextIntlClientProvider` toman el locale desde `getLocale()`.

## Catálogos

- `messages/en.json` es la fuente de verdad.
- `messages/es.json` contiene la traducción completa (1,611 textos).
- `messages/ko.json` mantiene sus traducciones; las claves nuevas que no estaban traducidas se rellenaron con el valor inglés para conservar la paridad del test.
- `src/i18n/request.ts` importa `en.json` y hace deep merge del locale seleccionado encima. Una clave ausente cae al inglés en lugar de mostrar la ruta cruda.
- `src/i18n/messages.test.ts` verifica paridad de claves para `es` y `ko`. Si se agrega una clave a `en.json`, hay que agregarla también a los otros catálogos para que el test pase.

## Cobertura actual

- Navegación, login, panel, bandeja de entrada, agenda, contactos, embudos, difusiones, automatizaciones, notificaciones, agentes de IA y configuración.
- Ajustes de voz, respuestas rápidas, apariencia y negocios/moneda.
- Fechas: `src/lib/i18n/date-locale.ts` mapea `es`/`ko`/`en` a las locales de `date-fns`; los formateadores de inbox, agenda, notificaciones, uso de IA, automatizaciones, contactos y negocios usan el locale de la app. Los formatos con `Intl` usan `toLocaleDateString(locale, …)`.
- Datos de arranque: plantillas de Automatizaciones (nombre, descripción y mensajes por defecto), nombres/descripciones de temas, etiquetas de moneda y embudo/etapas por defecto. La siembra de embudos para cuentas nuevas usa los textos traducidos y la cuenta actual quedó con `Embudo de ventas`.
- Verificación: typecheck limpio; 16 vistas con Playwright en producción con `lang=es`; 1,611 textos validados con `@formatjs/icu-messageformat-parser` (0 errores). La suite completa conserva 5 fallas preexistentes ajenas a i18n (`date-utils` y `whatsapp/send`); el test de catálogos pasa.

## Pendientes conocidos

- El constructor de Flujos (BETA) y el constructor de mensajes interactivos (compartido con Respuestas rápidas) aún conservan textos hardcodeados en inglés.
- Las notificaciones generadas por la base (`title`/`body` del trigger de la migración `027_notifications.sql`) siguen en inglés. Actualmente no hay notificaciones almacenadas.
- Las fechas de ejecuciones de Flujos y algunos identificadores técnicos de logs de Automatizaciones pueden verse sin traducir.
- El catálogo coreano no está traducido para las funciones nuevas; usa respaldo en inglés.

## Cómo añadir texto

1. Agregar la clave a `messages/en.json` y a `messages/es.json`; para conservar la paridad, agregarla también a `messages/ko.json`.
2. Importar `useTranslations("Namespace")` en el componente y usar `useLocale()` cuando se trate de fechas.
3. Validar ICU/deep merge y ejecutar `npm run typecheck` y `npx vitest run src/i18n/messages.test.ts`.
4. Hacer deploy en Coolify. Si el cambio es de locale o de build, el rebuild es obligatorio.
