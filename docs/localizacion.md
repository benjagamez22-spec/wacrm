# Localización de la interfaz

## Locale activo

- `NEXT_PUBLIC_APP_LOCALE=es` en `.env.local` y en Coolify (app `wacrm`).
- La variable se lee en `src/i18n/request.ts`. Es de build: cambiarla exige redeploy.
- `<html lang="es">` y `NextIntlClientProvider` toman el locale desde `getLocale()`.

## Catálogos

- `messages/en.json` es la fuente de verdad.
- `messages/es.json` contiene la traducción completa (1,895 textos).
- `messages/ko.json` mantiene sus traducciones; las claves nuevas que no estaban traducidas se rellenaron con el valor inglés para conservar la paridad del test.
- `src/i18n/request.ts` importa `en.json` y hace deep merge del locale seleccionado encima. Una clave ausente cae al inglés en lugar de mostrar la ruta cruda.
- `src/i18n/messages.test.ts` verifica paridad de claves para `es` y `ko`. Si se agrega una clave a `en.json`, hay que agregarla también a los otros catálogos para que el test pase.

## Cobertura actual

- Navegación, login, panel, bandeja de entrada, agenda, contactos, embudos, difusiones, automatizaciones, notificaciones, agentes de IA y configuración.
- Ajustes de voz, respuestas rápidas, apariencia y negocios/moneda.
- Constructor de mensajes interactivos y su vista previa; errores de validación de payloads interactivos.
- Barra, leyenda y fechas de ejecución del editor de Flujos; cierre accesible de diálogos y sheets.
- Trigger SQL de notificaciones: título y cuerpo de asignaciones en español (migración `045_notifications_es.sql`).
- Autenticación: registro, errores de inicio de sesión, recuperación de contraseña, restablecimiento, callback y aceptación de invitaciones; los errores de Supabase se mapean a mensajes en español.
- Alta manual, disponibilidad, reagendado y configuración de Agenda (recursos, servicios y bloqueos) en español.
- Fechas: `src/lib/i18n/date-locale.ts` mapea `es`/`ko`/`en` a las locales de `date-fns`; los formateadores de inbox, agenda, notificaciones, uso de IA, automatizaciones, contactos, negocios y ejecuciones de Flujos usan el locale de la app. Los formatos con `Intl` usan `toLocaleDateString(locale, …)`.
- Datos de arranque: plantillas de Automatizaciones (nombre, descripción y mensajes por defecto), nombres/descripciones de temas, etiquetas de moneda y embudo/etapas por defecto. La siembra de embudos para cuentas nuevas usa los textos traducidos y la cuenta actual quedó con `Embudo de ventas`.
- Verificación: typecheck limpio; 16 vistas con Playwright en producción con `lang=es`; constructor interactivo, editor de Flujos (flujo de prueba creado y eliminado), trigger de notificaciones (transacción con rollback) y autenticación verificados; 1,895 textos validados con `@formatjs/icu-messageformat-parser` (0 errores). El test de autenticación cubrió registro (labels, placeholders y validaciones), recuperación, error de login, invitación inválida y una invitación temporal real (autenticado e invitado) que se eliminó sin aceptar. La ruta de callback tiene 6/6 tests unitarios y se probó un enlace real de recuperación (flujo implícito) sin cambiar la contraseña; el submit de registro se interceptó para confirmar el redirect al callback. La suite completa conserva 5 fallas preexistentes ajenas a i18n (`date-utils` y `whatsapp/send`); el test de catálogos pasa.

## Pendientes conocidos

- Los correos de confirmación y recuperación de Supabase dependen de las plantillas del panel de Supabase y pueden llegar en inglés.
- Quedan toasts, errores y textos hardcodeados en el compositor de la bandeja (IA, grabación, subida), el hilo de mensajes, la configuración de WhatsApp, miembros/invitaciones, la ficha de contacto y algunos formularios de Flujos.
- Algunos `aria-label`, placeholders y textos de estado siguen en inglés en formularios y controles.
- El título del navegador ya es `737 Agency · CRM`, pero todavía no sigue el nombre/logo de la cuenta; el favicon sigue estático.
- El catálogo coreano no está traducido para las funciones nuevas; usa respaldo en inglés.

## Cómo añadir texto

1. Agregar la clave a `messages/en.json` y a `messages/es.json`; para conservar la paridad, agregarla también a `messages/ko.json`.
2. Importar `useTranslations("Namespace")` en el componente y usar `useLocale()` cuando se trate de fechas.
3. Validar ICU/deep merge y ejecutar `npm run typecheck` y `npx vitest run src/i18n/messages.test.ts`.
4. Hacer deploy en Coolify. Si el cambio es de locale o de build, el rebuild es obligatorio.
