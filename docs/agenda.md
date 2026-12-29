# Agenda y citas

## Modelo

- `agenda_resources`: consultorio o doctor, zona horaria, horario laboral, rejilla y aviso mínimo.
- `agenda_services`: catálogo de servicios con duración.
- `agenda_blocks`: bloqueos (comida, vacaciones, eventos externos importados de Google).
- `appointments`: citas de la cuenta, con contacto, recurso, servicio, estado, notas y vínculo con Google Calendar.
- `agenda_offers`: ofertas temporales que usa el agente de voz.

La restricción `ex_appointments_no_overlap` (índice de exclusión con `btree_gist`) impide que dos citas activas del mismo recurso se solapen, incluso ante carreras.

## Configuración (Configuración → Agenda)

- **Consultorios y doctores:** nombre, zona horaria, activo, intervalo de citas, aviso mínimo y horarios por día (varios tramos por día). Los formularios se abren desde cada recurso.
- **Calendario de Google por recurso:** cada recurso puede elegir un calendario propio; si no, usa el predeterminado de la cuenta. Un calendario propio es exclusivo y no puede ser el predeterminado actual. Detalle en `docs/google-calendar.md`.
- **Servicios:** nombre, duración (5–480 min) y activo; se pueden añadir, editar y eliminar.
- **Bloqueos:** alta y borrado de bloqueos manuales para un recurso. Los bloqueos importados de Google Calendar se muestran con insignia y no se borran desde aquí.
- Las escrituras usan el cliente de Supabase del navegador y las policies RLS de la cuenta (recursos/servicios: admin; bloqueos: agent). Los formularios se deshabilitan si el usuario no tiene permiso de administración (`canEditSettings`); en Ajustes la edición queda, en la práctica, para owner/admin.
- Si un recurso tiene citas asociadas, la base rechaza su borrado; el formulario muestra el error.

## Alta manual

- Entrada: **Agenda → Nueva cita**, visible para agentes o roles superiores (`useCan("send-messages")`).
- Al abrir, llama a `POST /api/agenda/bootstrap`: garantiza que la cuenta tenga al menos `Consultorio` y `Consulta` (siembra con service-role, siempre acotada al `account_id` de la sesión) y devuelve los recursos/servicios activos.
- Selecciona un contacto existente, consultorio/doctor, servicio, fecha, hora disponible y notas opcionales.
- La fecha y hora se interpretan en la zona horaria del recurso seleccionado.
- `POST /api/agenda/availability` (`requireRole("agent")`) calcula los horarios reales del día con rejilla de **5 minutos** y sin aviso mínimo, respetando horario laboral, bloqueos y citas activas. Para reagendar acepta `appointmentId` y reutiliza recurso, servicio y duración.
- `POST /api/agenda/appointments` valida y crea la cita; guarda `created_by = 'operator'` y sincroniza con Google Calendar.
- El agente de voz mantiene su rejilla (`slot_step_min`) y aviso mínimo (`min_notice_min`).

Cuerpo de creación:

```json
{
  "contactId": "uuid",
  "resourceId": "uuid",
  "serviceId": "uuid",
  "startsAt": "2027-01-15T22:00:00.000Z",
  "notes": "opcional"
}
```

Cuerpo de disponibilidad:

```json
{
  "resourceId": "uuid",
  "serviceId": "uuid",
  "date": "2027-01-15"
}
```

Para reagendado, `POST /api/agenda/availability` recibe `{ "appointmentId": "uuid", "date": "2027-01-15" }`.

## Reagendado manual

- Botón **Reagendar** en cada cita de la Agenda.
- El diálogo pide una nueva fecha y un horario disponible real.
- `PATCH /api/agenda/appointments/{id}` ejecuta `rescheduleManualAppointment`: valida el nuevo hueco (excluyendo la cita actual), cancela la vieja y crea la nueva `rescheduled` en una transacción con la RPC `agenda_reschedule_appointment`.
- Conserva contacto, recurso, servicio, duración y notas; `created_by = 'operator'`; sincroniza ambos registros con Google Calendar.

## Cancelación manual

- Botón **Cancelar** en cada cita activa de la Agenda (misma condición de agente que alta/reagendado).
- Pide confirmación: la cita queda en historial con estado `cancelled`, libera el horario y sincroniza la eliminación del evento de Google Calendar.
- `POST /api/agenda/appointments/{id}/cancel` (`requireRole("agent")`) ejecuta `cancelAppointment` y responde `{ appointment }`.

## Verificación

- `npm run typecheck`: limpio.
- Suite completa: 747/752; las 5 fallas son preexistentes (`date-utils` y `whatsapp/send`).
- Ajustes → Agenda (E2E real): alta y borrado de un servicio, un bloqueo y un consultorio temporal; cleanup 0. Captura: `ui-check/agenda-settings.png`.
- Alta manual (E2E real): contacto de prueba, `2027-01-15 16:00` en `America/Mexico_City`; respuesta 201 con `created_by: operator`; cita visible. El mismo flujo reagendó a las 16:30 (PATCH 200); se limpiaron las dos filas y se eliminó el evento de Google. No quedaron citas, bloqueos, servicios ni consultorios de prueba.
- Cancelación manual (E2E real): cita temporal `2027-01-15 16:00` creada desde la Agenda y cancelada con el botón **Cancelar** y el diálogo de confirmación; `POST /api/agenda/appointments/{id}/cancel` respondió 200 con estado `cancelled`; el evento de Google se eliminó (`google_event_id: null`, `google_sync_pending: false`), la fila desapareció de la Agenda y el cleanup borró la cita temporal. No quedaron datos de la prueba.
- Calendario de Google por recurso (E2E real): recurso y calendario temporales; la cita se creó solo en el calendario del recurso, un cambio de horario hecho en Google se jaló al CRM, el PATCH para usar ese calendario como predeterminado respondió 400, el recurso volvió al predeterminado (moviendo la cita y borrando el evento anterior) y la cancelación eliminó el evento. Cleanup total; los triggers de calendario duplicado/predeterminado y el índice de bloqueos por recurso se verificaron en SQL.
- Capturas: `ui-check/manual-appointment-dialog.png`, `ui-check/manual-appointment-created.png`, `ui-check/manual-appointment-rescheduled.png`, `ui-check/manual-appointment-cancel-dialog.png` y `ui-check/manual-appointment-cancelled.png`.
- Google Calendar (27-dic): la descripción del evento usa texto neutral (`Cita confirmada.` + notas + aviso de actualización) y no incluye nombres internos. Se re-sincronizó la cita de Julio y se auditaron 77 eventos del calendario conectado, con 0 descripciones que mencionaran `wacrm`.

## Pendientes

- Convertir eventos externos de Google en citas requiere definir reglas de contacto/nombre/teléfono.
