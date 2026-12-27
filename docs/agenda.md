# Agenda y citas

## Modelo

- `agenda_resources`: consultorio o doctor, zona horaria, horario laboral, rejilla y aviso mínimo.
- `agenda_services`: catálogo de servicios con duración.
- `agenda_blocks`: bloqueos (comida, vacaciones, eventos externos importados de Google).
- `appointments`: citas de la cuenta, con contacto, recurso, servicio, estado, notas y vínculo con Google Calendar.
- `agenda_offers`: ofertas temporales que usa el agente de voz.

La restricción `ex_appointments_no_overlap` (índice de exclusión con `btree_gist`) impide que dos citas activas del mismo recurso se solapen, incluso ante carreras.

## Alta manual

- Entrada: **Agenda → Nueva cita**, visible para agentes o roles superiores (`useCan("send-messages")`).
- Selecciona un contacto existente, consultorio/doctor, servicio, fecha, hora y notas opcionales.
- La fecha y hora se interpretan en la zona horaria del recurso seleccionado.
- `POST /api/agenda/appointments` (autenticado, `requireRole("agent")`) valida y crea la cita; devuelve `{ appointment }`.
- `bookManualAppointment` usa una rejilla de **5 minutos** y **no aplica el aviso mínimo**. El agente de voz conserva la rejilla y el aviso configurados en el recurso.
- En ambos casos se respetan horario laboral, bloqueos y citas activas; la inserción guarda `created_by = 'operator'`.
- La cita se sincroniza con Google Calendar al crearse; al cancelarse se borra el evento.

Cuerpo de la petición:

```json
{
  "contactId": "uuid",
  "resourceId": "uuid",
  "serviceId": "uuid",
  "startsAt": "2027-01-15T22:00:00.000Z",
  "notes": "opcional"
}
```

## Verificación

- `npm run typecheck`: limpio.
- Suite completa: 730/735; las 5 fallas son preexistentes (`date-utils` y `whatsapp/send`).
- E2E real en producción con Playwright: contacto de prueba, `2027-01-15 16:00` en `America/Mexico_City`; respuesta 201 con `created_by: operator`; cita visible en la Agenda. Al terminar se canceló por API v1 (200), Google devolvió `google_event_id: null` y la fila de prueba se borró. No quedaron citas ni eventos de prueba.
- Capturas: `ui-check/manual-appointment-dialog.png` y `ui-check/manual-appointment-created.png`.

## Pendientes

- UI/API para configurar recursos, servicios y bloqueos (hoy defaults + SQL).
- Reagendar desde el panel; la API v1 ya tiene reagendado.
- Mostrar disponibilidad real en el formulario para evitar intentos con horario ocupado.
- Sembrar defaults al abrir el formulario en cuentas nuevas sin recursos/servicios (hoy requiere que existan).
