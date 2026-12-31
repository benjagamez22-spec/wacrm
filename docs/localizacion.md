# LocalizaciÃ³n de la interfaz

## Locale activo

- `NEXT_PUBLIC_APP_LOCALE=es` en `.env.local` y en Coolify (app `wacrm`).
- La variable se lee en `src/i18n/request.ts`. Es de build: cambiarla exige redeploy.
- `<html lang="es">` y `NextIntlClientProvider` toman el locale desde `getLocale()`.

## CatÃ¡logos

- `messages/en.json` es la fuente de verdad.
- `messages/es.json` contiene la traducciÃ³n completa (1,991 textos).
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
- VerificaciÃ³n: typecheck limpio; 16 vistas con Playwright en producciÃ³n con `lang=es`; constructor interactivo, editor de Flujos (flujo de prueba creado y eliminado), trigger de notificaciones (transacciÃ³n con rollback) y autenticaciÃ³n verificados; 1,991 textos validados con `@formatjs/icu-messageformat-parser` (0 errores). El test de autenticaciÃ³n cubriÃ³ registro (labels, placeholders y validaciones), recuperaciÃ³n, error de login, invitaciÃ³n invÃ¡lida y una invitaciÃ³n temporal real (autenticado e invitado) que se eliminÃ³ sin aceptar. La ruta de callback tiene 6/6 tests unitarios y se probÃ³ un enlace real de recuperaciÃ³n (flujo implÃ­cito) sin cambiar la contraseÃ±a; el submit de registro se interceptÃ³ para confirmar el redirect al callback. La suite completa conserva 5 fallas preexistentes ajenas a i18n (`date-utils` y `whatsapp/send`); el test de catÃ¡logos pasa.

## Pendientes conocidos

- Los correos de Supabase (confirmación y recuperación) siguen en inglés: el plan gratuito con SMTP por defecto bloquea la edición de plantillas; hace falta plan de pago o SMTP propio.
- La conversión de eventos externos de Google en citas de paciente requiere definir reglas de contacto, nombre y teléfono; hoy se importan como bloqueos.
- Quedan algunos `aria-label`, placeholders y textos de estado en pantallas fuera de las siete superficies cubiertas (por ejemplo, difusiones, automatizaciones y otras vistas de Flujos); se aplicará el mismo patrón cuando entren en alcance.
- El catálogo coreano no está traducido para las funciones nuevas; usa respaldo en inglés.

## Actualización 2026-12-31

- Se localizaron los 54 toasts/errores literales que la auditoría encontró y los atributos/texto JSX de las siete superficies del pendiente: compositor, hilo de mensajes, WhatsApp, miembros/invitaciones, ficha de contacto y formularios de Flujos.
- Se añadieron 58 claves y los tres catálogos quedaron en 1,991 textos con paridad.
- Se añadieron `src/i18n/toast-literals.test.ts` (escanea todos los componentes con AST de TypeScript) y `src/i18n/ui-literals.test.ts` (atributos y texto JSX en las siete superficies). Suite 752/757, con las 5 fallas preexistentes; typecheck y build correctos.

## CÃ³mo aÃ±adir texto

1. Agregar la clave a `messages/en.json` y a `messages/es.json`; para conservar la paridad, agregarla tambiÃ©n a `messages/ko.json`.
2. Importar `useTranslations("Namespace")` en el componente y usar `useLocale()` cuando se trate de fechas.
3. Validar ICU/deep merge y ejecutar `npm run typecheck` y `npx vitest run src/i18n/messages.test.ts`.
4. Hacer deploy en Coolify. Si el cambio es de locale o de build, el rebuild es obligatorio.
