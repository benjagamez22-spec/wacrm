# LocalizaciÃ³n de la interfaz

## Locale activo

- `NEXT_PUBLIC_APP_LOCALE=es` en `.env.local` y en Coolify (app `wacrm`).
- La variable se lee en `src/i18n/request.ts`. Es de build: cambiarla exige redeploy.
- `<html lang="es">` y `NextIntlClientProvider` toman el locale desde `getLocale()`.

## CatÃ¡logos

- `messages/en.json` es la fuente de verdad.
- `messages/es.json` contiene la traducciÃ³n completa (1,904 textos).
- `messages/ko.json` mantiene sus traducciones; las claves nuevas que no estaban traducidas se rellenaron con el valor inglÃ©s para conservar la paridad del test.
- `src/i18n/request.ts` importa `en.json` y hace deep merge del locale seleccionado encima. Una clave ausente cae al inglÃ©s en lugar de mostrar la ruta cruda.
- `src/i18n/messages.test.ts` verifica paridad de claves para `es` y `ko`. Si se agrega una clave a `en.json`, hay que agregarla tambiÃ©n a los otros catÃ¡logos para que el test pase.

## Cobertura actual

- NavegaciÃ³n, login, panel, bandeja de entrada, agenda, contactos, embudos, difusiones, automatizaciones, notificaciones, agentes de IA y configuraciÃ³n.
- Ajustes de voz, respuestas rÃ¡pidas, apariencia y negocios/moneda.
- Constructor de mensajes interactivos y su vista previa; errores de validaciÃ³n de payloads interactivos.
- Barra, leyenda y fechas de ejecuciÃ³n del editor de Flujos; cierre accesible de diÃ¡logos y sheets.
- Trigger SQL de notificaciones: tÃ­tulo y cuerpo de asignaciones en espaÃ±ol (migraciÃ³n `045_notifications_es.sql`).
- AutenticaciÃ³n: registro, errores de inicio de sesiÃ³n, recuperaciÃ³n de contraseÃ±a, restablecimiento, callback y aceptaciÃ³n de invitaciones; los errores de Supabase se mapean a mensajes en espaÃ±ol.
- Alta manual, disponibilidad, reagendado y configuraciÃ³n de Agenda (recursos, servicios y bloqueos) en espaÃ±ol.
- Fechas: `src/lib/i18n/date-locale.ts` mapea `es`/`ko`/`en` a las locales de `date-fns`; los formateadores de inbox, agenda, notificaciones, uso de IA, automatizaciones, contactos, negocios y ejecuciones de Flujos usan el locale de la app. Los formatos con `Intl` usan `toLocaleDateString(locale, â€¦)`.
- Datos de arranque: plantillas de Automatizaciones (nombre, descripciÃ³n y mensajes por defecto), nombres/descripciones de temas, etiquetas de moneda y embudo/etapas por defecto. La siembra de embudos para cuentas nuevas usa los textos traducidos y la cuenta actual quedÃ³ con `Embudo de ventas`.
- VerificaciÃ³n: typecheck limpio; 16 vistas con Playwright en producciÃ³n con `lang=es`; constructor interactivo, editor de Flujos (flujo de prueba creado y eliminado), trigger de notificaciones (transacciÃ³n con rollback) y autenticaciÃ³n verificados; 1,904 textos validados con `@formatjs/icu-messageformat-parser` (0 errores). El test de autenticaciÃ³n cubriÃ³ registro (labels, placeholders y validaciones), recuperaciÃ³n, error de login, invitaciÃ³n invÃ¡lida y una invitaciÃ³n temporal real (autenticado e invitado) que se eliminÃ³ sin aceptar. La ruta de callback tiene 6/6 tests unitarios y se probÃ³ un enlace real de recuperaciÃ³n (flujo implÃ­cito) sin cambiar la contraseÃ±a; el submit de registro se interceptÃ³ para confirmar el redirect al callback. La suite completa conserva 5 fallas preexistentes ajenas a i18n (`date-utils` y `whatsapp/send`); el test de catÃ¡logos pasa.

## Pendientes conocidos

- Los correos de confirmaciÃ³n y recuperaciÃ³n de Supabase dependen de las plantillas del panel de Supabase y pueden llegar en inglÃ©s.
- Quedan toasts, errores y textos hardcodeados en el compositor de la bandeja (IA, grabaciÃ³n, subida), el hilo de mensajes, la configuraciÃ³n de WhatsApp, miembros/invitaciones, la ficha de contacto y algunos formularios de Flujos.
- Algunos `aria-label`, placeholders y textos de estado siguen en inglÃ©s en formularios y controles.
- El tÃ­tulo del navegador ya es `737 Agency Â· CRM`, pero todavÃ­a no sigue el nombre/logo de la cuenta; el favicon sigue estÃ¡tico.
- El catÃ¡logo coreano no estÃ¡ traducido para las funciones nuevas; usa respaldo en inglÃ©s.

## CÃ³mo aÃ±adir texto

1. Agregar la clave a `messages/en.json` y a `messages/es.json`; para conservar la paridad, agregarla tambiÃ©n a `messages/ko.json`.
2. Importar `useTranslations("Namespace")` en el componente y usar `useLocale()` cuando se trate de fechas.
3. Validar ICU/deep merge y ejecutar `npm run typecheck` y `npx vitest run src/i18n/messages.test.ts`.
4. Hacer deploy en Coolify. Si el cambio es de locale o de build, el rebuild es obligatorio.

