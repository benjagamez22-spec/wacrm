# Google Calendar (F3)

Integración entre la agenda de wacrm y Google Calendar. La conexión OAuth es por cuenta; cada recurso puede apuntar a su propio calendario o usar el predeterminado de la cuenta.

## Qué hace

- **wacrm → Google:** cada cita activa se copia a Google Calendar. Si se
  reagenda o cancela en wacrm, el evento se mueve o se borra.
- **Google → wacrm (citas de wacrm):** si la cita se mueve o cancela en
  Google, la cita se actualiza o cancela en wacrm.
- **Google → wacrm (eventos externos):** los eventos ocupados del
  calendario conectado que no son citas de wacrm se importan como
  bloqueos de agenda (`agenda_blocks`) visibles en la Agenda y que
  quitan disponibilidad.
- **No** se crean citas de paciente a partir de eventos externos de
  Google. Un evento externo es un bloqueo, no una cita.
- La descripción de los eventos generados usa texto neutral (`Cita confirmada.`,
  notas y aviso de actualización) y no debe mencionar herramientas internas.
- Cada recurso puede sincronizar a un calendario propio; los recursos sin
  calendario propio usan el calendario predeterminado de la cuenta.

## Requisitos

1. Migraciones `043_google_calendar.sql` y `046_resource_google_calendars.sql`
   aplicadas.
2. Env vars:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - Opcional: `GOOGLE_OAUTH_REDIRECT_URI` (por defecto
     `${NEXT_PUBLIC_SITE_URL}/api/integrations/google-calendar/callback`).
3. Cliente OAuth 2.0 tipo **Web application** en Google Cloud con la
   Google Calendar API habilitada.
4. URI de redireccionamiento autorizada:
   `https://<dominio-de-wacrm>/api/integrations/google-calendar/callback`
5. Scope: `https://www.googleapis.com/auth/calendar`.
6. Si la app está en modo Testing, la cuenta que conecta debe estar en
   **Test users**.

## Conectar

Desde la Agenda:

1. Pulsar **Connect Google Calendar**.
2. Autorizar la cuenta de Google.
3. La tarjeta debe quedar en **Connected** y mostrar el correo.

El endpoint `GET /api/integrations/google-calendar/connect` exige rol
admin. El callback (`GET .../callback`) valida:

- la firma HMAC del `state`;
- que la cookie `gcal_oauth_state` coincida con el nonce;
- que la cuenta y el usuario del `state` sigan siendo los de la sesión.

Los tokens se guardan cifrados (`ENCRYPTION_KEY`) en
`google_calendar_connections`, una fila por cuenta. La tabla solo es
accesible con `service_role`; el dashboard no puede leer las
credenciales directamente.

## Elegir calendario

La tarjeta de la Agenda elige el calendario **predeterminado** de la cuenta.
Aplica a los recursos que no tienen un calendario propio. Al cambiarlo:

- las citas activas futuras de los recursos sin calendario propio se migran:
  se crean en el calendario nuevo y se borran las copias anteriores;
- se eliminan los bloqueos importados de esos recursos del calendario anterior;
- se limpia el `sync_token` y se importan los eventos externos del nuevo
  calendario;
- si el calendario elegido está asignado a algún recurso, el cambio se rechaza.

Cada cita migrada recibe un ID de evento **nuevo**, para no reutilizar un
ID que Google conserva como tombstone `cancelled` en el calendario
anterior. Los tombstones no se muestran en la Agenda ni cuentan como
eventos activos.

### Calendario por recurso

En **Configuración → Agenda**, cada recurso puede elegir un **Calendario de
Google** propio o dejar el predeterminado de la cuenta.

- Un calendario propio no puede ser el predeterminado actual ni estar
  asignado a otro recurso. El selector oculta esas opciones.
- Al cambiarlo, el trigger de la migración 046 marca las citas activas
  futuras del recurso como `google_sync_pending` y borra sus bloqueos
  importados; el formulario dispara una sincronización para mover los
  eventos.
- El sync agrupa a los recursos por calendario efectivo: el grupo del
  predeterminado y un grupo por calendario de recurso.
- Los bloqueos importados son únicos por recurso y evento, así que varios
  recursos que comparten el calendario predeterminado no se pisan.

## Estado y operación

| Endpoint | Uso |
|---|---|
| `GET /api/integrations/google-calendar/status` | Estado seguro para la tarjeta (sin credenciales). |
| `GET /api/integrations/google-calendar/calendars` | Lista los calendarios escribibles de la cuenta conectada. |
| `PATCH /api/integrations/google-calendar/connection` | Cambia el calendario predeterminado y migra las citas de recursos sin calendario propio; rechaza calendarios asignados a un recurso. |
| `DELETE /api/integrations/google-calendar/connection` | Desconecta; borra token y bloqueos importados. Los eventos ya copiados a Google permanecen. |
| `POST /api/integrations/google-calendar/sync` | “Sync now” manual. |
| `GET /api/integrations/google-calendar/cron` | Sincronización periódica; requiere `x-cron-secret` = `AUTOMATION_CRON_SECRET`. |

El cron se puede invocar desde el host, por ejemplo cada 5 minutos:

```sh
curl -sS -H "x-cron-secret: $(cat /root/.wacrm-google-sync-secret)" \
  https://crm.agencia737.com/api/integrations/google-calendar/cron
```

## Cómo sincroniza

- La creación inicial usa el UUID de la cita sin guiones (32 caracteres
  hex) como id de evento: reintentos no duplican eventos. Al migrar de
  calendario se asigna un id nuevo (mismo prefijo más sufijo aleatorio)
  para no reutilizar un id que Google ya conserva como tombstone.
- Al fallar la copia de una cita, queda `google_sync_pending = true` y el
  cron la reintenta. Un fallo de Google no bloquea la reserva en wacrm.
- El calendario efectivo de una cita es `resource.google_calendar_id ??
  connection.calendar_id`; `appointments.google_calendar_id` guarda dónde
  vive el evento actual. Si el calendario efectivo cambia, la cita se mueve
  con un ID de evento nuevo.
- El sync agrupa recursos por calendario efectivo: el grupo predeterminado
  (recursos sin calendario propio) y un grupo por calendario de recurso.
- El grupo predeterminado usa el `syncToken` incremental de Google. Los
  calendarios de recurso no tienen token propio todavía: se escanean
  completos en cada sincronización y se reconcilian citas ausentes y
  bloqueos obsoletos.
- Un `syncToken` caducado (410 GONE) provoca una sincronización completa
  y un token nuevo.
- Los eventos externos se importan en una ventana de 120 días; los que
  están marcados como libres (`transparency = transparent`) no se
  importan. Los eventos del calendario predeterminado bloquean a todos los
  recursos de ese grupo; los de un calendario de recurso bloquean a su
  recurso.
- El calendario conectado se guarda en `calendar_id` y es el predeterminado
  para los recursos sin calendario propio.

## Archivos

- `src/lib/google-calendar/api.ts` — cliente REST de Calendar.
- `src/lib/google-calendar/oauth.ts` — OAuth, state, tokens y conexión.
- `src/lib/agenda/google-sync.ts` — push/pull por grupos y conciliación.
- `src/lib/agenda/calendar-groups.ts` — agrupación de recursos por calendario.
- `src/components/settings/agenda-settings.tsx` — selector de calendario por recurso.
- `supabase/migrations/046_resource_google_calendars.sql` — columnas, triggers e índice de bloqueos por recurso.
- `src/app/api/integrations/google-calendar/*` — endpoints.
- `src/app/(dashboard)/agenda/page.tsx` — tarjeta y bloqueos.

## Verificación

- E2E real con un recurso y un calendario temporales: el recurso se asignó
  desde **Configuración → Agenda**, la cita se creó solo en su calendario,
  un cambio de horario hecho en Google se jaló al CRM y la cita se movió al
  calendario predeterminado al quitarle el propio. El PATCH para usar su
  calendario como predeterminado respondió 400. La cancelación borró el
  evento y la limpieza eliminó cita, recurso y calendario temporal.
- Transacción SQL: un calendario específico no puede repetirse entre
  recursos ni ser el predeterminado de la cuenta; los bloqueos se admiten
  una vez por recurso y evento.
- Pruebas de agenda/Google: 51/51. Suite completa: 742/747 (5 fallas
  preexistentes de `date-utils` y `whatsapp/send`).
- `docs/agenda.md` conserva el detalle del calendario por recurso.

## Limitaciones y pendientes

- **Testing:** en OAuth Testing el refresh token de Google puede caducar
  a los 7 días. Para clientes hay que publicar/verificar la app o usar
  Google Workspace.
- **Eventos externos como bloqueos:** no se convierten en citas de
  paciente. Si se necesita importar eventos externos como citas, hay que
  definir reglas (nombre/teléfono/contacto).
- **Calendarios de recurso exclusivos:** un calendario propio solo puede
  estar asignado a un recurso; no se comparte. El predeterminado no puede
  usarse como calendario propio mientras sea el predeterminado.
- **Costo de escaneo:** los calendarios de recurso se consultan completos en
  cada sync (sin token por calendario). Si crece el número de doctores, el
  siguiente paso es guardar tokens incrementales por calendario.
