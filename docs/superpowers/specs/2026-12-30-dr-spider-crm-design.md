# Dr-Spider Pediatría · tenant con skin original, datos y voz

**Fecha:** 2026-12-30
**Estado:** implementado y verificado (2026-12-31)
**Alcance:** opción B del brainstorming (cuenta nueva + skin + agenda de demo + agente de voz propio)

## Contexto

El CRM multitenant de 737 Agency ya tiene marca por cuenta (`accounts.name`,
`accounts.logo_url`) y un sistema de apariencia por dispositivo (modo
claro/oscuro y cinco acentos). No tiene skins de marca. Se quiere una
versión para el pediatra Benjamín Garza de Luna que sirva como demo de venta
y como muestra de personalización para futuros clientes.

El login exterior seguirá siendo el de agencia 737. La migración a un dominio
propio se hará únicamente si el doctor compra.

## Identidad

- **Nombre de cuenta y marca visible:** `Dr-Spider Pediatría`.
- **Titular / propietario:** `Dr. Benjamín Garza de Luna`, Médico Pediatra.
- **Login de demo:** `demo.drspider@agencia737.com`; contraseña en archivo
  privado fuera del repositorio. No se usa un correo real del doctor.
- **Logo:** original, una araña amigable con estetoscopio; sin máscara, traje
  ni elementos del personaje de Marvel. Será el logo de la cuenta, el favicon
  y la marca del sidebar.
- **Título del navegador:** `Dr-Spider Pediatría · CRM`.
- **Favicon:** el logo original de la cuenta.

## Skin

Enfoque elegido: **Tela amigable**.

- Paleta rojo/azul de marca sobre las superficies actuales, compatible con
  claro/oscuro.
- Telarañas tenues en las esquinas; no en el contenido de tablas ni formularios.
- Una araña mascota original (logo) y una araña pequeña que acompaña al
  puntero; se atenúa sobre formularios y desaparece en móvil.
- El cursor nativo no se reemplaza; el efecto no intercepta clics.
- Respeta `prefers-reduced-motion`.
- Se activa por cuenta desde **Configuración → Marca**, solo owner/admin.
- Cuando la skin está activa, el color de acento personal no se aplica; la
  interfaz lo explica y el admin puede volver a `Estándar`.
- Otros tenants no ven la skin y conservan su apariencia actual.

Valores de skin: `default` y `dr_spider`.

## Datos de demo

- **Recurso:** Dr. Benjamín Garza de Luna, zona `America/Mexico_City`.
- **Horario:** lunes a viernes 09:00–18:00; sábado 09:00–14:00.
- **Servicios:** Consulta pediátrica (30 min), Control de niño sano (20 min),
  Valoración inicial (40 min).
- **Pacientes:** 6 pacientes infantiles ficticios; Mateo Pérez se añade con la llamada de prueba que se conserva.
- **Citas:** 6 citas ficticias base del 12 al 16 de enero de 2027; Mateo Pérez queda el 12 de enero a las 9:30.
- **Sin Google Calendar** conectado en esta demo.
- Los datos son de demostración y sustituibles.

## Voz

- Agente de voz propio, nombre propuesto **Ara**.
- Saludo personalizado con `Dr-Spider Pediatría` y agente `Ara`.
- Mismas herramientas de agenda, consulta de citas, reagenda, cancelación,
  recados, conocimiento y fin de llamada; resumen en español.
- Se usa la **Llamada de prueba** dentro del CRM; esta versión no incluye
  número telefónico ni transferencia real.
- La configuración del agente se provisiona por cuenta; no se reutiliza el
  agente de `Clínica Vital`.

## Arquitectura

### Datos
- Nueva migración `047_account_skin.sql`: columna `accounts.skin` (`text NOT
  NULL DEFAULT 'default'`) con restricción de valores `default` / `dr_spider`.
- La columna es de cuenta, no de usuario; el logo sigue en el bucket de
  branding por cuenta.

### Servidor
- `getCurrentAccount` selecciona e incluye `skin` en su contexto.
- `PATCH /api/account` acepta `skin` validado; solo admin+ y con rate limit
  existente.
- `GET /api/account` devuelve la skin.

### Cliente
- `useAuth` incluye `skin` en `AccountSummary` y lo refresca tras guardar.
- `DashboardShell` aplica `data-skin` a `<html>` mientras la cuenta está
  autenticada y limpia el atributo al salir.
- **Configuración → Marca** muestra selector de skin y guarda con el resto de
  la marca.
- **Configuración → Apariencia** oculta/nota el selector de acento cuando una
  skin de marca controla la paleta.
- La skin se renderiza solo en el dashboard; el login sigue en 737 Agency.

### Assets
- Logo original en SVG y su carga al bucket `branding` de la nueva cuenta.
- Fondo de telaraña y mascota/cursor en `public/skins/dr-spider/`.
- Sin FFmpeg ni video para la skin: es una capa web en tiempo real.

### Alta del tenant
- Se crea un usuario de autenticación nuevo y se usa el trigger de cuenta
  existente; se ajustan nombre, perfil y marca.
- Se cargan logo, skin, agenda, servicios, pacientes y citas con scripts de
  servicio.
- Se provisiona el agente de voz por el flujo existente del CRM.
- Se deja un login privado para la demo.

## Seguridad y aislamiento

- La skin es cosmética; no cambia RLS ni permisos de datos.
- Solo owner/admin puede cambiarla.
- El nuevo tenant no comparte datos con la cuenta principal ni con
  `Clínica Vital`.
- No se exponen credenciales ni API keys en el repo.

## Fuera de alcance

- Personaje, máscara, traje o imágenes oficiales de Marvel.
- Número telefónico real, transferencia o dominio propio (se migran si el
  doctor compra).
- Video personalizado.
- Un editor libre de CSS por cliente; en esta fase hay una skin construida.
- Fotos del consultorio como fondo del CRM.
- Marca del login exterior.

## Verificación

- Migración aplicada y lectura de skin por REST.
- Build y typecheck.
- Tests existentes + prueba de validación de skin.
- Navegador: login del tenant, título, favicon, logo, skin en claro/oscuro,
  cursor en escritorio, ausencia de cursor en móvil/reduced-motion, cambio de
  skin como admin y bloqueo para no-admin.
- Agenda: 6 citas y servicios; sin tocar los otros dos tenants.
- Voz: provisión de `Ara`, Llamada de prueba y webhook con resumen en español.
- Producción en `crm.agencia737.com` y documentación de credenciales privadas.

## Documentación

Actualizar `docs/demo-venta.md` o crear `docs/dr-spider.md`, y registrar la
decisión correspondiente en `DECISIONES.md`. Commit y push al final.
