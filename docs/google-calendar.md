# Google Calendar (F3)

Integración por cuenta entre la agenda de wacrm y Google Calendar.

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

## Requisitos

1. Migración `043_google_calendar.sql` aplicada.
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

La tarjeta de la Agenda permite a un admin elegir entre los calendarios
**escribibles** de la cuenta conectada. Al cambiar:

- las citas activas futuras se migran: se crean en el calendario nuevo y
  se borran las copias del calendario anterior;
- se eliminan los bloqueos importados del calendario anterior;
- se limpia el `sync_token` y se importan los eventos externos del nuevo
  calendario.

Cada cita migrada recibe un ID de evento **nuevo**, para no reutilizar un
ID que Google conserva como tombstone `cancelled` en el calendario
anterior. Los tombstones no se muestran en la Agenda ni cuentan como
eventos activos.

## Estado y operación

| Endpoint | Uso |
|---|---|
| `GET /api/integrations/google-calendar/status` | Estado seguro para la tarjeta (sin credenciales). |
| `GET /api/integrations/google-calendar/calendars` | Lista los calendarios escribibles de la cuenta conectada. |
| `PATCH /api/integrations/google-calendar/connection` | Cambia de calendario y migra las citas activas futuras. |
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
- La copia de citas activas futuras se hace al conectar y cuando no hay
  `sync_token`. Después se usa el `syncToken` incremental de Google.
- Un `syncToken` caducado (410 GONE) provoca una sincronización completa
  y un token nuevo.
- Los eventos externos se importan en una ventana de 120 días; los que
  están marcados como libres (`transparency = transparent`) no se
  importan.
- El calendario conectado se guarda en `calendar_id`; por defecto es el
  primario y se puede cambiar con el selector.

## Archivos

- `src/lib/google-calendar/api.ts` — cliente REST de Calendar.
- `src/lib/google-calendar/oauth.ts` — OAuth, state, tokens y conexión.
- `src/lib/agenda/google-sync.ts` — push/pull y conciliación.
- `src/app/api/integrations/google-calendar/*` — endpoints.
- `src/app/(dashboard)/agenda/page.tsx` — tarjeta y bloqueos.

## Limitaciones y pendientes

- **Testing:** en OAuth Testing el refresh token de Google puede caducar
  a los 7 días. Para clientes hay que publicar/verificar la app o usar
  Google Workspace.
- **Eventos externos como bloqueos:** no se convierten en citas de
  paciente. Si se necesita importar eventos externos como citas, hay que
  definir reglas (nombre/teléfono/contacto).
- **Un calendario por cuenta/resource:** para varios doctores haría falta
  una conexión/calendario por `agenda_resources`.
- La UI de la Agenda sigue en inglés (pendiente de localización de F1).
