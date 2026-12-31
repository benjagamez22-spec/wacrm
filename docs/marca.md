# Marca por cuenta

Cada cuenta puede mostrar su propio nombre y logo en la parte superior del sidebar. La configuración está en **Configuración → Marca** y solo la pueden editar propietarios y administradores.

## Datos

- `accounts.name`: nombre visible de la marca; también se usa en invitaciones del equipo.
- `accounts.logo_url`: URL pública del logo (migración `044_account_branding.sql`).
- Bucket `branding`: público para lectura, con escritura/borrado limitado a owner/admin de la cuenta dueña de la carpeta `account-<account_id>/`.
- Límite: 2 MB; formatos PNG, JPG, WebP, GIF y SVG.
- `accounts.skin`: skin visual de la cuenta (migración `047_account_skin.sql`); valores `default` y `dr_spider`.

## Skins de marca

La skin es una propiedad de la cuenta, no del dispositivo. Se configura en
**Configuración → Marca** y solo la editan owner/admin. Otros tenants no la
ven. El modo claro/oscuro sigue siendo una preferencia del usuario.

- `default`: aspecto normal de 737 Agency.
- `dr_spider`: paleta roja/azul, telarañas tenues, mascota original y una
  araña que acompaña al puntero. El cursor nativo no se reemplaza, el efecto
  no bloquea clics y se oculta en móvil o con `prefers-reduced-motion`.
- Cuando una skin está activa, controla el acento de la cuenta. **Configuración
  → Apariencia** lo explica y oculta el selector de acento personal; el selector
  de modo claro/oscuro sigue disponible.
- El logo sigue siendo independiente de la skin. En `dr_spider`, el sidebar
  muestra el logo y, si la cuenta tiene nombre propio, también el nombre.
- La skin `dr_spider` no usa imágenes del personaje de Marvel. El logo y las
  telarañas son originales del proyecto.

## Lógica del sidebar

1. Si la cuenta tiene `logo_url`, se muestra el logo. Con la skin `dr_spider`, también se muestra el nombre de la cuenta.
2. Si no hay logo pero el nombre de la cuenta difiere del nombre del usuario, se muestra un monograma y el nombre de la cuenta.
3. Si no hay logo y es una cuenta personal (el nombre coincide con el del usuario), se muestra el logo y nombre de **737 Agency** usando `public/brand/737-agency.png`.

El chip de rol se mantiene en la parte inferior del sidebar. El texto genérico `Plantilla de CRM para WhatsApp` ya no se muestra.

## Título del navegador y favicon

El panel genera sus metadatos en el servidor con la misma marca del sidebar
(`src/app/(dashboard)/layout.tsx` + `src/lib/brand/account-document.ts`):

- **Título:** `Marca · CRM`. La marca es el nombre de la cuenta cuando tiene
  logo o un nombre propio distinto al del usuario; si es una cuenta personal
  sin logo, queda `737 Agency · CRM`. Las páginas de acceso mantienen
  `737 Agency · CRM`.
- **Favicon:** `logo_url` si la cuenta tiene logo; si no, un monograma SVG
  con la inicial de la cuenta cuando el nombre es propio; si es personal,
  el icono base `/icon`.
- El layout del panel es dinámico porque lee la cuenta y el perfil en cada
  petición. `getCurrentAccount` incluye `profileName` para que la decisión
  coincida con el sidebar.
- El título y el favicon se mantienen al navegar dentro del panel y al
  recargar; no se manejan desde el cliente.

## API y autenticación

- `PATCH /api/account` acepta `name`, `logo_url` y/o `skin`; requiere rol admin+. `logo_url` admite `null` para quitar el logo y valida que sea http(s); `skin` solo acepta `default` o `dr_spider`.
- `useAuth` y `getCurrentAccount` cargan `logo_url` y `skin` junto con el nombre de la cuenta.
- La subida del archivo se hace desde el cliente a Supabase Storage; el PATCH solo persiste el nombre y la URL.

## Verificación

Prueba real en producción con Playwright: subir un logo temporal, cambiar el nombre a `Clínica Prueba`, comprobar el sidebar, quitar el logo, comprobar el monograma y restaurar el fallback `737 Agency`. Al terminar, la cuenta quedó con su nombre original (`Miguel Medina`) y `logo_url=null`; los dos objetos temporales del bucket se eliminaron.

El título y el favicon del panel siguen la marca de la cuenta: `Clínica Vital` muestra `Clínica Vital · CRM` con un monograma `C`, y `Miguel Medina` conserva `737 Agency · CRM` con `/icon`. Se verificó al navegar y recargar. También se puso un logo temporal a la cuenta demo: el favicon lo tomó y al retirarlo volvió al monograma. Pruebas de marca/contexto: 11/11; suite 747/752. Decisión D-027.

### Verificación de skins (2026-12-31)

- `Dr-Spider Pediatría` se creó como tercer tenant con logo original, skin
  `dr_spider` y agente `Ara`; la skin se guarda/restaura desde Configuración →
  Marca (PATCH 200).
- El título quedó `Dr-Spider Pediatría · CRM`; el favicon es el logo; el
  sidebar muestra logo + nombre. Modo claro y móvil verificados; en móvil el
  cursor queda oculto.
- `Clínica Vital` conserva su título y no recibe `data-skin`.
- Suite 750/755 con las 5 fallas preexistentes; `typecheck` y build
  correctos; migración 047 aplicada. Detalle en [`docs/dr-spider.md`](dr-spider.md) y decisión D-030.

## Regla de marca blanca

- Ningún contenido generado para clientes o pacientes (eventos de Google Calendar, invitaciones, mensajes y textos de pantalla) debe mencionar **wacrm**, **Retell**, **Zernio**, **Supabase**, **Meta**, **OpenAI** ni **Anthropic**. WhatsApp y Google Calendar se nombran solo porque son las integraciones que el cliente conecta.
- La descripción de los eventos de Google usa texto neutral: `Cita confirmada.` y, si hay notas, `Notas: …`. No menciona plataformas internas.
- La pantalla `Agente de voz` no muestra el proveedor ni el ID de voz del proveedor; el ID se conserva internamente para guardar el agente.
- Las integraciones que el cliente configura (Google Calendar y WhatsApp) pueden nombrarse solo donde son necesarias para configurarlas; no son la marca del producto. La configuración de IA ya no muestra proveedor ni modelo: el proveedor se deduce internamente de la clave, y el uso de IA ya no lista modelos.
- Las API keys nuevas usan el prefijo neutral `crm_live_`; las ya emitidas con el prefijo anterior se siguen aceptando. Los webhooks usan `X-Crm-Event`, `X-Crm-Webhook-Id` y `X-Crm-Signature`. La interfaz de voz usa `/api/voice/agent*`; las rutas anteriores quedan como alias de compatibilidad.
- Los errores que devuelven los proveedores (registro de WhatsApp, plantillas, IA y voz) pasan por `sanitizeCustomerText` antes de mostrarse; no deben reintroducir nombres internos. La clave visible del agente de voz se renombró a `Agente de voz`.
- Pruebas de regresión: `src/lib/agenda/google-sync.test.ts`, `src/i18n/messages.test.ts`, `src/lib/api-keys/keys.test.ts`, `src/lib/webhooks/deliver.test.ts` y `src/lib/brand/sanitize.test.ts`.
