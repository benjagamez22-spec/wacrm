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
| Pacientes ficticios | 6 |
| Citas ficticias | 6, del 12 al 16 de enero de 2027 |
| Agente de voz | `Camila`, español de México, resumen en español |
| Google Calendar | No conectado en la demo; no es necesario para este guion |
| Teléfono | La demo usa llamada web; aún no hay número telefónico asignado |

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
   favicon muestre la `C`; después, que **Agenda** tenga las seis citas de
   enero y **Configuración → Agenda** los tres servicios.
3. Abrir **Configuración → Voz**. Con el agente activo, pulsar **Llamada
   de prueba**; el diálogo muestra el agente `Camila` y la clínica. No se
   usa la consola del proveedor.
4. Comprobar micrófono y grabación de pantalla. No se necesita número
   telefónico para la demo.
5. En el diálogo, pulsar **Iniciar llamada**, permitir el micrófono y
   hablar según el guion. Al colgar, pulsar **Terminar llamada** y esperar
   a que el diálogo indique que la llamada terminó.

## Guion de la llamada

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
> **Paciente:** ¿Me das el primer horario disponible, por favor?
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
5. Si se quiere repetir la demo, eliminar la cita y la ficha creadas
   durante la llamada; los seis pacientes y las seis citas base deben
   quedar intactos.

La llamada y el resumen se guardan en la misma cuenta. El resumen lo
genera la configuración post-llamada del agente; no se traduce después
en otro proveedor.

## Guion del video (2–3 minutos)

| Tiempo | Toma |
|---|---|
| 0:00–0:15 | Entrar como Dra. Valeria Ortiz y mostrar **Agenda** con seis citas de consultorio. |
| 0:15–0:30 | Mostrar que el asistente atiende llamadas y consulta la agenda real. Abrir **Configuración → Voz** e iniciar **Llamada de prueba**. |
| 0:30–1:35 | Llamada: la paciente pide consulta general, Camila ofrece horarios reales y agenda. No mostrar paneles del proveedor ni nombres de herramientas. |
| 1:35–1:55 | Cerrar el diálogo y mostrar la cita nueva en **Agenda**. |
| 1:55–2:20 | Abrir la ficha de la paciente y mostrar el resumen en español y la transcripción en **Bandeja de entrada**. |
| 2:20–2:45 | Cierre comercial: menos llamadas perdidas, agenda llenada sin fricción y contexto listo para la asistente. |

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

La cuenta demo, los datos ficticios y el agente están listos. La prueba
de simulación del agente reservó una cita real contra la agenda demo y
la limpieza dejó de nuevo 6 pacientes y 6 citas. **Falta grabar el video
de la llamada y el resumen**; esa es la única pieza manual de F4.

Para repetir la demo se puede usar la cuenta `Clínica Vital`; no hace
falta limpiar la cuenta principal. El guion de voz de la cuenta principal
(agente `Sofía`) sigue disponible para la aceptación técnica.
