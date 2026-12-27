# Marca por cuenta

Cada cuenta puede mostrar su propio nombre y logo en la parte superior del sidebar. La configuración está en **Configuración → Marca** y solo la pueden editar propietarios y administradores.

## Datos

- `accounts.name`: nombre visible de la marca; también se usa en invitaciones del equipo.
- `accounts.logo_url`: URL pública del logo (migración `044_account_branding.sql`).
- Bucket `branding`: público para lectura, con escritura/borrado limitado a owner/admin de la cuenta dueña de la carpeta `account-<account_id>/`.
- Límite: 2 MB; formatos PNG, JPG, WebP, GIF y SVG.

## Lógica del sidebar

1. Si la cuenta tiene `logo_url`, se muestra el logo.
2. Si no hay logo pero el nombre de la cuenta difiere del nombre del usuario, se muestra un monograma y el nombre de la cuenta.
3. Si no hay logo y es una cuenta personal (el nombre coincide con el del usuario), se muestra el logo y nombre de **737 Agency** usando `public/brand/737-agency.png`.

El chip de rol se mantiene en la parte inferior del sidebar. El texto genérico `Plantilla de CRM para WhatsApp` ya no se muestra.

## API y autenticación

- `PATCH /api/account` acepta `name` y/o `logo_url`; requiere rol admin+. `logo_url` admite `null` para quitar el logo y valida que sea http(s).
- `useAuth` y `getCurrentAccount` cargan `logo_url` junto con el nombre de la cuenta.
- La subida del archivo se hace desde el cliente a Supabase Storage; el PATCH solo persiste el nombre y la URL.

## Verificación

Prueba real en producción con Playwright: subir un logo temporal, cambiar el nombre a `Clínica Prueba`, comprobar el sidebar, quitar el logo, comprobar el monograma y restaurar el fallback `737 Agency`. Al terminar, la cuenta quedó con su nombre original (`Miguel Medina`) y `logo_url=null`; los dos objetos temporales del bucket se eliminaron.

El título del navegador ya es `737 Agency · CRM`, pero todavía no sigue el nombre/logo de la cuenta; el favicon sigue estático. Queda pendiente hacerlos dinámicos por cuenta.

## Regla de marca blanca

- Ningún contenido generado para clientes o pacientes (eventos de Google Calendar, invitaciones, mensajes y textos de pantalla) debe mencionar **wacrm**, **Retell**, **Zernio**, **Supabase**, **Meta**, **OpenAI** ni **Anthropic**. WhatsApp y Google Calendar se nombran solo porque son las integraciones que el cliente conecta.
- La descripción de los eventos de Google usa texto neutral: `Cita confirmada.` y, si hay notas, `Notas: …`. No menciona plataformas internas.
- La pantalla `Agente de voz` no muestra el proveedor ni el ID de voz del proveedor; el ID se conserva internamente para guardar el agente.
- Las integraciones que el cliente configura (Google Calendar y WhatsApp) pueden nombrarse solo donde son necesarias para configurarlas; no son la marca del producto. La configuración de IA ya no muestra proveedor ni modelo: el proveedor se deduce internamente de la clave, y el uso de IA ya no lista modelos.
- Las API keys nuevas usan el prefijo neutral `crm_live_`; las ya emitidas con el prefijo anterior se siguen aceptando. Los webhooks usan `X-Crm-Event`, `X-Crm-Webhook-Id` y `X-Crm-Signature`. La interfaz de voz usa `/api/voice/agent*`; las rutas anteriores quedan como alias de compatibilidad.
- Los errores que devuelven los proveedores (registro de WhatsApp, plantillas, IA y voz) pasan por `sanitizeCustomerText` antes de mostrarse; no deben reintroducir nombres internos. La clave visible del agente de voz se renombró a `Agente de voz`.
- Pruebas de regresión: `src/lib/agenda/google-sync.test.ts`, `src/i18n/messages.test.ts`, `src/lib/api-keys/keys.test.ts`, `src/lib/webhooks/deliver.test.ts` y `src/lib/brand/sanitize.test.ts`.
