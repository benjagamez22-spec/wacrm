# F4 · Demo y venta — Clínica Vital

La cuenta demo es un tenant separado (`Clínica Vital`) y no la cuenta
principal. La cuenta principal conserva sus datos de aceptación y su
conexión de Google. La demo es para prospectos de consultorios que
necesitan agenda y llamadas sin perder citas.

## Insumos de la demo

| Qué | Valor |
|---|---|
| URL | `https://crm.agencia737.com` |
| Titular | Dra. Valeria Ortiz |
| Clínica | Clínica Vital |
| Login | `dra.valeria@clinicavital.mx` (contraseña en archivo privado, fuera del repo) |
| Recurso | Dra. Valeria Ortiz, `America/Mexico_City` |
| Horario | Lunes a viernes 09:00–18:00; sábado 09:00–14:00 |
| Servicios | Consulta general (30 min), Consulta de seguimiento (20), Valoración inicial (40) |
| Pacientes ficticios | 7: los 6 base y Laura Méndez, de la llamada grabada |
| Citas ficticias | 7: las 6 base del 12 al 16 de enero de 2027 y Laura el 12 de enero a las 9:30 |
| Agente de voz | `Camila`, español de México, resumen en español |
| Google Calendar | No conectado en la demo; no es necesario para este guion |
| Teléfono | La demo usa llamada web; aún no hay número telefónico asignado |
| Video F4 | `f4-video/renders/f4-demo-clinica-vital.mp4` (2:28, llamada real con paciente simulada) |

Las credenciales se guardan en el archivo privado
`.wacrm-demo-login.txt` de la carpeta de trabajo, fuera del repo. No se
versionan aquí. El correo de la titular es una dirección de la clínica
ficticia.

Los datos y el guion usan fechas fijas. Si la grabación se hace después
del 16 de enero de 2027, actualizar primero las citas ficticias o usar
una fecha futura.

## Preparación

1. Entrar a `https://crm.agencia737.com` con la titular demo.
2. Confirmar que el título del navegador diga `Clínica Vital · CRM` y que el
   favicon muestre la `C`; después, que **Agenda** tenga las seis citas base
   de enero y la cita de Laura que dejó la grabación, y **Configuración →
   Agenda** los tres servicios.
3. Abrir **Configuración → Voz**. Con el agente activo, pulsar **Llamada
   de prueba**; el diálogo muestra el agente `Camila` y la clínica. No se
   usa la consola del proveedor.
4. Comprobar micrófono y grabación de pantalla. No se necesita número
   telefónico para la demo.
5. En el diálogo, pulsar **Iniciar llamada**, permitir el micrófono y
   hablar según el guion. Al colgar, pulsar **Terminar llamada** y esperar
   a que el diálogo indique que la llamada terminó.

## Guion de la llamada

La grabación final de F4 usó una paciente simulada (voz TTS) y se conserva
como ejemplo en la cuenta demo: Laura Méndez, `55 9990 0001`, cita el
martes 12 de enero a las 9:30. Se inició desde **Configuración → Voz →
Llamada de prueba** y el video entregado la etiqueta como **Demo ·
paciente simulada**. Para una demo con voz humana el guion sirve igual;
usa nombre y teléfono de prueba y limpia la ficha al repetir.

La persona que graba usa un número que no esté en los contactos demo,
por ejemplo un número ficticio con lada 55. La llamada crea la ficha
nueva del paciente y la cita real en la agenda.

> **Camila:** Hola, soy Camila, asistente virtual de Clínica Vital. Esta
> llamada está siendo grabada para dar seguimiento a tu solicitud. ¿En
> qué puedo ayudarte?
>
> **Paciente:** Hola, quiero agendar una consulta general.
>
> **Camila:** Claro, ¿tienes alguna fecha o día preferido?
>
> **Paciente:** ¿Me das el primer horario disponible de la semana del 12 de
> enero, por favor?
>
> **Camila** consulta la agenda y ofrece tres horarios reales.
>
> **Paciente:** Prefiero el primero. Me llamo Laura Méndez.
>
> **Camila:** pide el teléfono, lo repite dígito por dígito y pide
> confirmación.
>
> **Paciente:** 55 9990 0001. Sí, es correcto.
>
> **Camila:** confirma la cita y se despide.

La paciente **no** pide diagnóstico, receta ni interpretación médica; si
lo hace, el agente debe decir que eso lo valora el doctor en la cita y
ofrecer agendar. El agente nunca inventa horarios: consulta la
disponibilidad real de wacrm.

## Recorrido después de colgar

1. **Agenda:** recargar; la cita nueva aparece en el primer hueco
   disponible. Abrir el día o usar **Actualizar**.
2. **Contactos:** abrir la ficha de Laura Méndez; debe existir la nota
   `📞 Resumen automático de la llamada` en español, con motivo,
   resultado y siguiente paso.
3. **Bandeja de entrada:** la conversación de canal `voice` debe mostrar
   la transcripción y el enlace a la ficha.
4. **Notificaciones:** revisar que el aviso de la llamada esté visible.
5. La grabación final dejó la ficha y la cita de Laura; para repetir la
   demo desde cero, eliminarlas y dejar los seis pacientes y las seis citas
   base. El video ya grabado se conserva fuera del CRM.

La llamada y el resumen se guardan en la misma cuenta. El resumen lo
genera la configuración post-llamada del agente; no se traduce después
en otro proveedor.

## Video F4 final (2:28)

El video final está en `f4-video/renders/f4-demo-clinica-vital.mp4` (16:9,
1080p, 30 fps). Abre directamente con la llamada real en pantalla y su
audio; no tiene pre-roll de Agenda ni de ajustes. La estructura es:

| Tiempo | Toma |
|---|---|
| 0:00–1:55 | Llamada real en pantalla. Título “Cada llamada puede ser una cita”, etiqueta “Demo · paciente simulada” y subtítulos con los turnos. Camila consulta la agenda, agenda la cita y confirma; no se muestran paneles del proveedor ni nombres de herramientas. |
| 1:55–2:02 | **Agenda:** la cita nueva de Laura Méndez el 12 de enero a las 9:30, junto a las seis citas base. |
| 2:02–2:10 | **Ficha:** la nota `Resumen automático de la llamada` en español. |
| 2:10–2:15 | **Bandeja:** el hilo de voz y el resumen lateral. |
| 2:15–2:19 | Claim: “Cada llamada, una cita”. |
| 2:19–2:28 | Cierre 737 Agency con CTA “Agenda una demo”. |

El video no menciona herramientas internas. La paciente es simulada y el
propio video lo indica; si se quiere una versión con voz humana, se repite
la llamada desde **Configuración → Voz → Llamada de prueba**.

En el video no se deben mencionar `wacrm`, `Retell`, `Supabase`, `Meta`,
`OpenAI`, `Anthropic` ni otros proveedores internos. WhatsApp y Google
Calendar sí son integraciones que el consultorio conecta y se pueden
nombrar.

## Mensaje comercial

- **Dolor:** recepción ocupada, llamadas perdidas en horas pico y
  pacientes que piden cita fuera del horario. La agenda se llena a mano y
  los recados se pierden.
- **Solución:** un asistente de voz que consulta la agenda real, agenda,
  reagenda, cancela y toma recados; al colgar deja la conversación y un
  resumen en la ficha del paciente.
- **Prueba:** el agente no inventa horarios, no da diagnóstico y avisa que
  la llamada se graba. La cita que dice haber agendado existe en el CRM.
- **Siguiente paso:** activar el número, la agenda y el agente del
  consultorio; empezar con un solo doctor y medir llamadas contestadas,
  citas creadas y llamadas recuperadas.
- **Precios:** usar la oferta comercial vigente; no tomarlos de este
  runbook.

## Estado de F4

F4 completo. La llamada final se grabó desde el CRM con voz de paciente
simulada y se conserva como ejemplo en la cuenta demo: Laura Méndez,
cita el martes 12 de enero a las 9:30 y resumen en español. La cuenta
queda con **7 pacientes, 7 citas y 1 llamada**; las seis citas base siguen
intactas.

El video final es `f4-video/renders/f4-demo-clinica-vital.mp4`: 2:28.5,
1920×1080, 30 fps, 16.9 MB, H.264/AAC. HyperFrames `check` pasó con 0
errores; se revisaron frames, cortes y hoja móvil. El audio se midió sobre
el MP4: integrado −14.3 LUFS, true peak −1.3 dBTP y 0 clipping. La
paciente simulada está etiquetada en la pieza y el cierre es 737 Agency
con CTA “Agenda una demo”.

Para repetir la demo se puede usar la cuenta `Clínica Vital`; no hace
falta limpiar la cuenta principal. El guion de voz de la cuenta principal
(agente `Sofía`) sigue disponible para la aceptación técnica.

## Variante personalizada: Dr-Spider Pediatría

La primera personalización de cliente es el tenant del Dr. Benjamín Garza de
Luna: `Dr-Spider Pediatría`, con skin original de araña, logo propio, agenda
pediátrica de ejemplo y agente `Ara`. El login sigue siendo el de agencia 737;
la migración a su dominio se hará si compra. Runbook, credenciales privadas y
verificación en [`docs/dr-spider.md`](dr-spider.md).
