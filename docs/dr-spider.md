# Dr-Spider Pediatría · tenant personalizado

Versión del CRM para el Dr. Benjamín Garza de Luna, pediatra. Sirve como
demo de venta para el doctor y como muestra de personalización por cuenta
para futuros clientes.

## Acceso

- **URL:** `https://crm.agencia737.com/login` (login de agencia 737).
- **Email:** `demo.drspider@agencia737.com`.
- **Contraseña:** en `D:\737 agency\737-crm\.wacrm-drspider-login.txt`, fuera del repo. No se versiona.
- **Cuenta:** `Dr-Spider Pediatría` (`fa965605-9d1b-45db-8be9-b4c3e9113929`).
- **Titular:** Dr. Benjamín Garza de Luna, `Médico Pediatra`.
- **Perfil:** Dr. Benjamín Garza de Luna; rol owner.

El login exterior y el dominio siguen siendo los de 737 Agency. La migración
a un dominio propio se hará si el doctor compra.

## Marca y skin

- **Título:** `Dr-Spider Pediatría · CRM`.
- **Favicon y logo:** logo original de una araña con estetoscopio, sin máscara,
  traje ni elementos del personaje de Marvel.
- **Sidebar:** logo + nombre `Dr-Spider Pediatría`; el nombre junto al logo se
  muestra solo con esta skin.
- **Skin:** `dr_spider`, con memoria de marca por cuenta en `accounts.skin`.
  Incluye paleta roja/azul, telarañas tenues en esquinas, mascota original y
  una araña que acompaña al puntero.
- **Comportamiento:** el cursor nativo se conserva, el efecto no intercepta
  clics, se oculta en móvil y respeta `prefers-reduced-motion`. El modo claro y
  el oscuro siguen disponibles.
- **Acento:** cuando la skin está activa, controla el color de acento; en
  **Configuración → Apariencia** se explica y se oculta el selector de acento.
- **Activación:** **Configuración → Marca → Skin de marca**; solo owner/admin.
  Se puede volver a `Estándar` en cualquier momento. Otros tenants no ven la
  skin.
- **Assets:** `public/skins/dr-spider/logo.svg` y `web-corner.svg`; el logo de
  la cuenta está en el bucket de branding.

La skin no usa la foto de la tarjeta del doctor ni imágenes de su consultorio.
La marca del doctor y la paleta roja/azul se conservan, pero el personaje
gráfico es original para evitar el uso sin licencia de propiedad intelectual
de terceros.

## Agenda de ejemplo

- **Recurso:** Dr. Benjamín Garza de Luna, `America/Mexico_City`.
- **Horario:** lunes a viernes 09:00–18:00; sábado 09:00–14:00.
- **Servicios:** Consulta pediátrica (30 min), Control de niño sano (20 min),
  Valoración inicial (40 min).
- **Citas:** 6 base del 12 al 16 de enero de 2027 y la cita creada por la
  llamada de voz de Mateo Pérez el 12 de enero a las 9:30.
- **Sin Google Calendar** conectado.

Los datos son ficticios. La cita de Mateo Pérez se conserva como ejemplo de
una llamada real al agente; si se quiere volver a la base de 6 contactos y 6
citas, hay que retirar esa ficha, su cita y la llamada asociada.

## Agente de voz

- **Nombre:** `Ara`.
- **Clínica:** `Dr-Spider Pediatría`.
- **Idioma:** `es-419`; voz en español de México; resumen en español.
- **Estado:** activo, con herramientas de agenda, reagenda, cancelación,
  recados, conocimiento y fin de llamada.
- **Teléfono:** sin asignar. La demo usa **Llamada de prueba** desde
  Configuración → Agente de voz.
- **ID del agente:** `agent_b41237c814322a8abf5e254246`.

### Llamada de prueba conservada

- **Paciente simulado:** Mateo Pérez, hijo de la persona que llama.
- **Llamada:** `call_0619984c9898016523862f99b4d`.
- **Resultado:** `Ara` consultó la agenda, ofreció el martes 12 a las 9:30,
  confirmó el teléfono, agendó la cita de **Consulta pediátrica** y guardó el
  resumen en español.
- **Resumen:** “El usuario llamó para agendar una consulta pediátrica para su
  hijo. La cita quedó agendada exitosamente para el martes 12 de enero a las
  9:30 a.m. No se requieren pasos adicionales.”
- **Conversación:** `b50a9df9-738b-476f-92f9-37f63cae8f43`.
- **Cita:** `168b9c11-2d80-4e1f-99ae-3642a72236c4`.
- **Contacto:** `3bafd31a-9697-4189-b4f5-505549409bf7`, teléfono
  `5512340298`.

La cita y el resumen aparecen en el CRM. El paciente es sintético; no es una
llamada de paciente real. Para una demo con voz humana, se puede usar el
micrófono en **Llamada de prueba**.

## Verificación (2026-12-31)

- Migración `047_account_skin.sql` aplicada; `accounts.skin` es obligatoria y
  solo admite `default` / `dr_spider`.
- `typecheck` y `build` de producción correctos.
- Suite: **750/755**; las 5 fallas son las preexistentes de `date-utils` (2) y
  WhatsApp `send` (3). Las 3 pruebas nuevas de skin pasan.
- Producción: título, favicon, logo, nombre en sidebar, `data-skin=dr_spider`,
  cursor y aviso de apariencia verificados. Modo claro y móvil correctos; en
  móvil el cursor queda oculto.
- Guardado del selector: PATCH `200` al pasar a Estándar y volver a Dr-Spider;
  el cambio persiste y se restaura.
- Aislamiento: `Clínica Vital` conserva `Clínica Vital · CRM` y no recibe la
  skin (`data-skin` ausente), con 6 citas.
- Voz: agente `Ara` provisionado por el CRM (HTTP 200); llamada real de prueba
  con paciente simulada agendó a Mateo Pérez y guardó el resumen. La cuenta
  queda con 7 pacientes, 7 citas, 1 llamada y 1 conversación.
- Despliegues de producción: `nalklxjqcgyx20a8zfpb0ufc` (skin inicial) y
  `9by1k8kfouxalu99xxgasnrt` (pulido final).

## Límites y siguientes pasos

- Login exterior en 737 Agency; si el doctor compra, migrar a su dominio y
  decidir si el acceso también lleva su marca.
- Sin número telefónico ni transferencia real todavía; la llamada de voz se
  prueba desde el CRM.
- La skin es una implementación construida; no es un editor libre de CSS por
  cliente. Cada cliente nuevo con una skin distinta requiere trabajo de diseño
  y código.
- No usar el personaje, máscara, traje o imágenes oficiales de Marvel sin
  licencia. El nombre comercial y la paleta del doctor son otra cosa.
- El video personalizado (opción C) queda pendiente; el video F4 existente es
  de `Clínica Vital`.
- Si el doctor compra: cambiar el correo de acceso al suyo, entregar el login
  con seguridad, conectar número/agente y evaluar dominio propio.

## Archivos

- Migración: `supabase/migrations/047_account_skin.sql`.
- Catálogo: `src/lib/skins.ts`.
- Skin: `src/components/skin/dr-spider-skin.tsx`.
- Ajuste de sidebar: `src/components/layout/sidebar.tsx`.
- Ajuste de API: `src/app/api/account/route.ts`.
- Marca y apariencia: `src/components/settings/brand-panel.tsx`, `appearance-panel.tsx`.
- Runbook general: [`docs/demo-venta.md`](demo-venta.md).
- Marca por cuenta: [`docs/marca.md`](marca.md).
