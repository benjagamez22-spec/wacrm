# Brief del Proyecto — CRM WhatsApp/Messenger/Instagram con IA (base wacrm)

**Fecha:** 2026-08-10
**Socios del proyecto:** Miguel (comercial, ventas, decisiones de producto) + Claude Code (arquitectura, desarrollo, deploys)

---

## 1. Visión

Ofrecer a pequeños negocios un CRM con bandeja unificada de WhatsApp, Messenger e Instagram, con un agente de IA que responde a sus clientes automáticamente. Cada negocio contrata el servicio, Miguel lo configura y lo vende bajo su propia marca. Sin repartir utilidad con nadie en esta etapa — es un producto que Miguel construye y opera con Claude Code como ejecución técnica, no con un socio 50/50.

**Fuera de alcance de este Brief:** proyectos grandes o colaboraciones externas. Si aparece una oportunidad de ese tamaño, se evalúa aparte y en su momento — no condiciona ni retrasa este plan.

---

## 2. Roles

| | Responsabilidad |
|---|---|
| **Miguel** | Conseguir clientes, definir condiciones comerciales, decidir prioridades, relación con cada negocio, exigir compromiso real (no solo un "sí" verbal) antes de invertir tiempo de desarrollo en un cliente nuevo |
| **Claude Code** | Arquitectura técnica, desarrollo del producto, configuración de infraestructura (VPS, Supabase, Docker/EasyPanel), documentación de cada paso, mantenimiento |

---

## 3. Decisión final: construir sobre wacrm — y por qué

Se evaluaron 7 alternativas antes de decidir. Resumen:

| Opción | Por qué se descartó |
|---|---|
| **Twenty** (CRM genérico) | Sin WhatsApp nativo, restricciones de marca blanca, no encaja con el enfoque de mensajería |
| **AgentKit solo** | No es un CRM (sin bandeja, pipeline ni dashboard), solo genera un bot puntual, un deploy completo por cliente |
| **Chatwoot** | Confirmado por sus propios mantenedores que NO es multi-tenant para revender a clientes no relacionados — exige un deploy + licencia Enterprise ($99/agente/mes) por cliente. A 10 clientes: ~$1,290/mes |
| **respond.io** | Su plan público ($159/mes) no incluye multi-workspace; eso requiere el plan Advanced ($279+/mes) sin precio claro para reventa |
| **Trengo** | Descartado de entrada: $405/mes por solo 10 usuarios/500 conversaciones |
| **GoHighLevel (GHL)** | El plan de reventa real (Agency Pro/SaaS Pro) cuesta $497/mes + WhatsApp $10/subcuenta + IA $97/subcuenta. A 10 clientes: ~$1,567/mes — la opción MÁS cara de todas, antes de facturar un solo peso |
| **trycompai/crm** | No es un CRM de mensajería — es un asistente de investigación de ventas B2B, y su multi-tenancy fue removida a propósito ("single tenant, deliberately") |
| **forjabots.com** | No es un CRM (compite con AgentKit, no con wacrm), no elimina el requisito de App Review de Meta, infraestructura distinta (Cloudflare) a la que ya se usa |

**wacrm gana porque:**
- Licencia **MIT** — se puede modificar y revender sin restricción
- **Multi-tenant real y confirmado en el código**: una sola instalación soporta múltiples cuentas de clientes aisladas (Row-Level Security), cada una con su propio número de WhatsApp — no hace falta un deploy completo por cliente
- **Cero costo de licencia recurrente** — corre en el VPS propio de Miguel
- Ya trae bandeja compartida, pipeline, broadcasts, automatizaciones y **un asistente de IA con base de conocimiento (RAG)** — no hay que construir el cerebro de IA desde cero
- WhatsApp ya funciona hoy conectando directo a la Cloud API de Meta, sin necesidad de un BSP (se evaluó 360dialog, ~$119/número/mes — no es necesario en esta etapa)

**Lo que falta por construir:** soporte de Messenger e Instagram (hoy wacrm solo tiene WhatsApp). Estimado: 3-4 semanas de desarrollo. Ver Fase 3.

---

## 4. Modelo de despliegue

**Una sola instalación de wacrm en el VPS de Miguel, multi-tenant.** Cada cliente nuevo se da de alta como una "cuenta" aislada dentro de esa misma instalación — no un servidor ni una instalación separada por cliente. Esto es lo que hace que el costo de operar 10 o 20 clientes sea prácticamente el mismo que operar 1 (solo cambia el uso de recursos del VPS, no licencias).

Nota: el VPS anterior de Hostinger ya no existe — Miguel comprará uno nuevo antes de desplegar a producción. Hasta entonces, desarrollo y pruebas en local.

---

## 5. Estrategia comercial — evitar el error de los últimos 2 años

Miguel identificó un patrón: negocios y posibles socios dicen "sí" y luego se enfrían sin comprometerse. Regla para este proyecto: **no se invierte tiempo de desarrollo específico para un cliente sin algo concreto de por medio** (depósito, contrato firmado, fecha definida) — un "sí" verbal no cuenta como cliente.

**Orden recomendado:**
1. Vender y pilotear con **WhatsApp únicamente** — ya funciona hoy, cero desarrollo adicional necesario. Sirve para conseguir el primer cliente real y validar que sí van a pagar y comprometerse, antes de invertir semanas en Messenger/Instagram.
2. En paralelo, iniciar el registro de App Review / Tech Provider ante Meta (tarda semanas, no depende de nosotros — conviene que corra en paralelo al desarrollo, no después).
3. Una vez validado que hay clientes reales pagando, avanzar con Messenger + Instagram (Fase 3) para ofrecer el paquete completo.

---

## 6. Estado actual (verificado 2026-08-10)

| Paso | Estado |
|---|---|
| Fork + clone (`benjagamez22-spec/wacrm` → `D:\wacrm`, rama `main`) | ✅ |
| `npm install` | ✅ |
| Dev server corrido al menos una vez | ✅ |
| Tablas de Supabase creadas (migraciones corridas) | ✅ |
| Configuración real de Supabase en variables de entorno | ✅ (2026-08-10) |
| Archivo con nombre correcto (`.env.local`) | ✅ Creado, `.env` viejo eliminado |
| Servidor local verificado (conecta a Supabase, `/login` responde 200) | ✅ (2026-08-10) |

---

## 7. Próximos pasos inmediatos

1. ~~Arreglar la configuración de entorno~~ ✅ Hecho (2026-08-10)
2. ~~Levantar el dev server local y confirmar que conecta a Supabase~~ ✅ Hecho (2026-08-10)
3. **Conseguir el primer cliente piloto comprometido** (con algo concreto de por medio) para WhatsApp-only. ← siguiente paso activo
4. Comprar el nuevo VPS y montar EasyPanel para el primer deploy real.
5. Iniciar en paralelo el registro de Meta para Tech Provider / App Review.
6. Una vez con el piloto validado: arrancar Fase 3 (plan técnico detallado de Messenger + Instagram — migraciones, archivos, orden de trabajo).

**Pendiente técnico menor:** aún falta `META_APP_SECRET` real en `.env.local` — no bloquea el desarrollo local, solo se necesita antes de conectar el primer número de WhatsApp real (paso 3-4).

---

## 8. Riesgos a vigilar

- **Repetir el patrón de "sí" sin compromiso** — aplicar la regla de la sección 5 sin excepciones.
- **Tiempo de App Review de Meta** — fuera de nuestro control, puede tardar semanas; por eso arranca en paralelo, no al final.
- **Escalar soporte operativo** — a partir de varios clientes activos, considerar quién atiende incidentes/soporte del día a día (no es urgente ahora, pero anotado para cuando crezca).
