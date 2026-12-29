# Voz con Retell (F2)

La voz vive en Retell; wacrm es el CRM que expone las herramientas HTTP
de agenda y base de conocimiento y recibe el resultado de la llamada
(D-016). El agente es un **Retell LLM** con *custom functions* que
llaman a la API v1 de wacrm. No se usa custom LLM por WebSocket en esta
fase.

## Qué se crea

- Un **Retell LLM** por cuenta con el prompt en español de México, el
  saludo (con aviso de grabación) y las herramientas.
- Un **agente** en Retell apuntando a ese LLM, con voz `retell-Andrea`,
  idioma `es-419`, timezone y webhook.
- Un análisis post-llamada con el preset `call_summary`, configurado para
  que Retell redacte el resumen en español de México.
- Una **API key de wacrm** con scopes `agenda:read`, `agenda:write` y
  `knowledge:read`; Retell la lleva en el header `Authorization` de
  cada custom function. Se guarda cifrada en `voice_agents`.
- Una fila en `voice_agents` (una por cuenta).

Las herramientas:

| Tool en Retell | Endpoint wacrm |
|---|---|
| `consultar_disponibilidad` | `POST /api/v1/agenda/availability` |
| `agendar_cita` | `POST /api/v1/agenda/appointments` |
| `consultar_citas` | `POST /api/v1/agenda/appointments/lookup` |
| `reagendar_cita` | `POST /api/v1/agenda/appointments/reschedule` |
| `cancelar_cita` | `POST /api/v1/agenda/appointments/cancel` |
| `tomar_recado` | `POST /api/v1/agenda/messages` |
| `buscar_conocimiento` | `POST /api/v1/knowledge/search` |
| `finalizar_llamada` | tool nativa `end_call` |
| `derivar_a_humano` | tool nativa `transfer_call` (solo con número de recepción) |

Las herramientas reciben el envelope de Retell
`{ name, call, args }`. El teléfono de quien llama sale de
`call.from_number`; para una llamada web sin número se pide al llamante
y se pasa en `args.phone`. En una llamada web el agente repite el
teléfono dígito por dígito y espera a que la persona lo confirme antes
de pasarlo a cualquier herramienta; nunca usa el placeholder
`{{user_number}}` literal. El `offer_id` de la última consulta de
disponibilidad se guarda como variable dinámica (`agenda_offer_id`) y
se aplica automáticamente al agendar o reagendar; el modelo solo copia
`starts_at` del horario elegido.

En una llamada web, en cuanto una herramienta conoce el teléfono
(agendar, dejar recado o consultar citas), wacrm guarda el enlace
`call_id -> contact_id` en `voice_calls`. El webhook usa ese contacto
para la conversación, la transcripción y el resumen. Solo si la llamada
termina sin que se haya conocido el teléfono se crea una ficha
sintética `Llamada web`.

## Requisitos

1. Migración `042_voice_retell.sql` aplicada.
2. `NEXT_PUBLIC_SITE_URL` apuntando a la URL **https pública** de wacrm
   (Retell no puede llamar a `localhost`).
3. `ENCRYPTION_KEY` (la misma de siempre) para cifrar la API key de
   Retell y la de las herramientas.
4. Una cuenta de Retell y una **API key con el badge de webhook**.
   Retell solo permite verificar firmas de webhook con una key que tenga
   ese badge; además debe poder administrar agentes y LLMs.

## Alta / actualización

Con sesión de administrador en wacrm:

```http
POST /api/voice/agent/provision
Content-Type: application/json

{
  "api_key": "key_…",
  "agent_name": "Sofía",
  "clinic_name": "Clínica Demo",
  "voice_id": "retell-Andrea",
  "language": "es-419",
  "transfer_number": "+529991234567",
  "timezone": "America/Mexico_City"
}
```

- `api_key` solo es obligatorio la primera vez; después se reutiliza la
  guardada. Un número vacío conserva el valor guardado.
- `greeting` es opcional. Si se manda, debe avisar que la llamada está
  siendo grabada (LFPDPPP).
- `transfer_number` es opcional; sin él, el agente toma un recado cuando
  le piden hablar con una persona.
- Si la cuenta ya tiene agente, se crea una versión borrador a partir de
  la publicada, se actualizan agente + LLM y se publica. Las versiones
  publicadas en Retell son inmutables.

`GET /api/voice/agent` devuelve la configuración sin secretos
(`agent_id`, `llm_id`, `phone_number`, `voice_id`, etc.).

## Webhook

El agente se crea con:

- `webhook_url = https://<wacrm>/api/voice/agent/webhook`
- `webhook_events = ["call_ended", "call_analyzed"]`
- `opt_in_signed_url = true`

Cada webhook se verifica con la API key de Retell de la cuenta
(`X-Retell-Signature: v=<ms>,d=<hmac-sha256(rawBody + timestamp)>`,
tolerancia ±5 min). Un evento inválido devuelve 401 sin escribir nada.

Al procesar:

- **`call_ended`**: crea/actualiza `voice_calls`, busca o crea el
  contacto (por el `contact_id` que ya enlazó una herramienta, por
  `from_number`, o ficha sintética `channel='voice'` como último
  recurso), crea una conversación con `channel='voice'` y
  `external_conversation_id = call_id`, y guarda la transcripción como
  mensajes (roles `agent` / `customer`).
- **`call_analyzed`**: guarda el resumen de Retell
  (`call_analysis.call_summary`, generado en español por la configuración
  post-llamada del agente) en `voice_calls` y lo crea **una sola vez** como
  nota en la ficha del contacto: `📞 Resumen automático de la llamada`.
- El procesamiento es idempotente: los reenvíos no duplican mensajes ni
  notas.

## Resumen en español

El alta/actualización del agente envía `post_call_analysis_data` con el
preset `call_summary` y un prompt en español de México (2 a 4 frases:
motivo, resultado, cita o recado y siguiente paso). El
`post_call_analysis_model` sigue siendo el de Retell (`tell-1`). wacrm
guarda el resumen tal cual y lo crea como nota; no hace una segunda
llamada de traducción ni añade otro proveedor. Decisión D-025.

Los resúmenes ya guardados no se reescriben solos; se actualizan al
reanalizar la llamada en Retell o con una llamada nueva. La llamada de
aceptación del 23-dic conserva su resumen histórico en inglés.

## Verificación

- Agente `agent_4fa0affb8b4edb787c13ec7d84`, versión 3 publicada con
  `post_call_analysis_data` visible en Retell.
- Reanálisis de una llamada de prueba: el resumen pasó de inglés a
  español (`El agente saludó al usuario...`). La llamada real
  `call_126bcc5e195e8ed3e3d63736a7e` no se modificó.
- Pruebas de post-llamada 2/2; suite completa 747/752 (5 fallas
  preexistentes).
- Llamada de prueba en el CRM (E2E real con micrófono simulado): API 200,
  conexión `gateway`, estado **En llamada**, cierre desde el diálogo,
  análisis en Retell y fila en wacrm con contacto, conversación y resumen;
  limpieza a 6 pacientes / 6 citas / 0 llamadas. Se eliminaron además dos
  llamadas de spike que habían quedado en la cuenta demo.

## Probar sin número

`Configuración → Voz → Llamada de prueba` inicia una llamada web desde el
propio CRM, sin abrir la consola del proveedor. En una llamada web no hay
`from_number`; el prompt pide el teléfono al llamante y las herramientas
lo reciben en `args.phone`. Con ese teléfono, la conversación queda en la
bandeja en el canal `voice` y el resumen en la ficha del paciente (no en
una ficha sintética). Si la llamada termina sin que el agente haya
conocido el teléfono, se crea la ficha `Llamada web`.

### Llamada de prueba en el CRM

- `POST /api/voice/agent/web-call` (solo admin) crea una web call v3 con el
  agente publicado de la cuenta; la API key nunca sale del servidor y se
  limita a 5 llamadas por minuto por usuario.
- El navegador se conecta con `retell-client-js-sdk@3.0.5`
  (`RetellWebClient`, adapter legado para llamadas v3 creadas en el
  servidor) usando `callId`, `access_token`, `transport` e `iceServers`.
- El diálogo de `Llamada de prueba` muestra agente/clínica, estado,
  temporizador y cierre; no muestra el nombre del proveedor. Al terminar,
  el webhook normal crea/actualiza la conversación y el resumen.
- Como la llamada usa un micrófono real del navegador y crea datos reales
  en el CRM, conviene usar un número de prueba; si no se da teléfono, la
  ficha sintética se borra al limpiar la demo.
- Archivos: `src/app/api/voice/agent/web-call/route.ts`,
  `src/components/settings/voice-test-call.tsx`,
  `src/components/settings/voice-settings.tsx`.

## Ajustes de Voz en el panel

`Settings → Voice agent` (solo administradores) muestra el agente
actual (estado, IDs, teléfono y proveedor) y permite actualizar nombre
del agente, clínica, voice ID, idioma, saludo, número de transferencia y,
opcionalmente, la API key de Retell. Guardar crea una versión borrador y
la publica. El saludo debe avisar que la llamada se está grabando. El
timezone del agente sigue el de la agenda.

## Pendiente de esta fase

- Número telefónico (EE. UU. de Retell para demo; Twilio MX cuando salga
  el RFC) y atarlo al agente con `agent_version: "latest_published"`.
- Falta el número real para activar la transferencia a recepción; la
  herramienta ya se agrega cuando existe `transfer_number`.
