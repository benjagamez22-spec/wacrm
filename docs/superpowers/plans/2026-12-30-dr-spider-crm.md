# Dr-Spider Pediatría Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Crear el tenant `Dr-Spider Pediatría` del Dr. Benjamín Garza de Luna con skin original de araña, logo propio, agenda de demo y agente de voz, usando el login de agencia 737 y sin tocar los otros tenants.

**Architecture:** La skin es una propiedad de cuenta (`accounts.skin`) que viaja por el contexto de autenticación y se aplica con tokens CSS y componentes de cliente en el dashboard. El tenant nuevo se crea con el flujo de auth existente, se siembra con la API de servicio y se provisiona la voz con el endpoint actual del CRM. El login exterior y el dominio no cambian.

**Tech Stack:** Next.js 16, React 19, TypeScript, Supabase (Postgres/RLS/Auth/Storage), Vitest, Playwright, Coolify.

## Global Constraints

- No usar imágenes, máscara o traje oficial de Spider-Man; la identidad es original.
- No tocar la cuenta principal (`f2196697-afa1-41e7-9d57-ee54f586c74d`) ni la demo `Clínica Vital` (`3cc3a5a2-3d03-4650-9621-c77c9a221fa9`).
- Login exterior sigue en `crm.agencia737.com`; no crear dominio propio.
- El logo es de la cuenta y se sube al bucket `branding`; no hardcodear el logo en el login.
- La skin es cosmética; no cambia RLS ni permisos.
- Todos los textos nuevos deben existir en `en`, `es` y `ko`.
- No commitear credenciales, tokens ni claves; los archivos privados viven fuera del repo.
- La app no debe fallar si la skin no está activa.

## File Structure

- `supabase/migrations/047_account_skin.sql` — columna `accounts.skin`.
- `src/lib/skins.ts` — catálogo, tipo y validación.
- `src/lib/skins.test.ts` — pruebas de validación.
- `src/lib/auth/account.ts` — `skin` en el contexto servidor.
- `src/hooks/use-auth.tsx` — `skin` en `AccountSummary`.
- `src/app/api/account/route.ts` — validar/guardar `skin`.
- `src/components/settings/brand-panel.tsx` — selector admin.
- `src/components/settings/appearance-panel.tsx` — nota cuando la skin fija paleta.
- `src/components/skin/dr-spider-skin.tsx` — fondo y cursor.
- `src/app/(dashboard)/dashboard-shell.tsx` — `data-skin` y montaje condicional.
- `src/app/globals.css` — tokens y fondos de la skin.
- `public/skins/dr-spider/` — telaraña y recursos visuales.
- `messages/{en,es,ko}.json` — textos nuevos.
- `docs/dr-spider.md` — runbook del tenant.
- `DECISIONES.md` — decisión nueva.
- Scripts de provisión en el workspace privado; no versionar secretos.

---

### Task 1: Contrato de skin en datos y API

**Files:**
- Create: `supabase/migrations/047_account_skin.sql`
- Create: `src/lib/skins.ts`
- Create: `src/lib/skins.test.ts`
- Modify: `src/lib/auth/account.ts`
- Modify: `src/hooks/use-auth.tsx`
- Modify: `src/app/api/account/route.ts`

**Interfaces:**
- Consumes: `getCurrentAccount()`, `useAuth()`, `PATCH /api/account`.
- Produces: `SkinId = "default" | "dr_spider"`, `isSkinId(value)`, `normalizeSkin(value)`, `account.skin` en servidor y cliente.

- [ ] **Step 1: Escribir el test de validación**

```ts
// src/lib/skins.test.ts
import { describe, expect, it } from "vitest";
import { DEFAULT_SKIN, isSkinId, normalizeSkin } from "./skins";

describe("skin ids", () => {
  it("accepts the known skins", () => {
    expect(isSkinId("default")).toBe(true);
    expect(isSkinId("dr_spider")).toBe(true);
  });
  it("rejects unknown skins", () => {
    expect(isSkinId("marvel")).toBe(false);
    expect(isSkinId(null)).toBe(false);
  });
  it("falls back to default", () => {
    expect(DEFAULT_SKIN).toBe("default");
    expect(normalizeSkin("nope")).toBe("default");
  });
});
```

- [ ] **Step 2: Ejecutar el test y verlo fallar**

Run: `npx vitest run src/lib/skins.test.ts`
Expected: FAIL porque `src/lib/skins.ts` no existe.

- [ ] **Step 3: Crear la migración**

```sql
alter table public.accounts
  add column if not exists skin text not null default 'default';

alter table public.accounts
  drop constraint if exists accounts_skin_check;

alter table public.accounts
  add constraint accounts_skin_check
  check (skin in ('default', 'dr_spider'));
```

- [ ] **Step 4: Crear catálogo y validación**

```ts
// src/lib/skins.ts
export const SKIN_IDS = ["default", "dr_spider"] as const;
export type SkinId = (typeof SKIN_IDS)[number];
export const DEFAULT_SKIN: SkinId = "default";

export function isSkinId(value: unknown): value is SkinId {
  return (
    typeof value === "string" &&
    (SKIN_IDS as ReadonlyArray<string>).includes(value)
  );
}

export function normalizeSkin(value: unknown): SkinId {
  return isSkinId(value) ? value : DEFAULT_SKIN;
}
```

- [ ] **Step 5: Propagar `skin` por servidor y cliente**

En `src/lib/auth/account.ts`:
- Importar `normalizeSkin` y `type SkinId`.
- Añadir `skin: SkinId` a `account` en `AccountContext`.
- Cambiar el select a `select("id, name, logo_url, skin")`.
- Devolver `skin: normalizeSkin(account.skin)`.

En `src/hooks/use-auth.tsx`:
- Importar `normalizeSkin` y `type SkinId`.
- Añadir `skin: SkinId` a `AccountSummary`.
- Cambiar el select a `select("id, name, default_currency, logo_url, skin")`.
- Añadir `skin: normalizeSkin(account.skin)` en `accountRow`.

- [ ] **Step 6: Validar y guardar `skin` en la API**

En `src/app/api/account/route.ts`:
- Importar `isSkinId`.
- Extender el cuerpo con `skin?: unknown`.
- Añadir `hasSkin`.
- Validar que `body.skin` sea `isSkinId`; si no, devolver 400 con `"'skin' must be 'default' or 'dr_spider'"`.
- Añadir `skin` al `update`.
- Ampliar el `select` del update y el tipo del body.
- El GET ya devuelve `ctx.account` con la skin.

- [ ] **Step 7: Ejecutar pruebas y typecheck**

Run: `npx vitest run src/lib/skins.test.ts src/lib/brand/account-document.test.ts src/lib/auth/account.test.ts`
Expected: PASS.
Run: `npm run typecheck`
Expected: sin errores.

- [ ] **Step 8: Commit**

```bash
git add supabase/migrations/047_account_skin.sql src/lib/skins.ts src/lib/skins.test.ts src/lib/auth/account.ts src/hooks/use-auth.tsx src/app/api/account/route.ts
git commit -m "feat(marca): skin por cuenta en datos y API"
```

### Task 2: Selector de skin y apariencia

**Files:**
- Modify: `src/components/settings/brand-panel.tsx`
- Modify: `src/components/settings/appearance-panel.tsx`
- Modify: `messages/en.json`, `messages/es.json`, `messages/ko.json`

**Interfaces:**
- Consumes: `account.skin`, `useAuth()`, `PATCH /api/account`.
- Produces: selector de skin admin que guarda en la cuenta; aviso de acento controlado.

- [ ] **Step 1: Añadir textos en los tres catálogos**

Agregar bajo `Settings.brand`:
- `skinLabel`: "Skin de marca" / "Brand skin" / "브랜드 스킨"
- `skinHint`: "Solo owner y admin pueden cambiar la personalidad visual de la cuenta."
- `skinDefault`: "Estándar"
- `skinDefaultDescription`: "La apariencia normal de 737 Agency."
- `skinDrSpider`: "Dr-Spider"
- `skinDrSpiderDescription`: "Telarañas, paleta roja/azul y una araña original que acompaña al puntero."

Agregar bajo `Settings.appearance`:
- `skinControlsAccent`: "La skin de marca de esta cuenta controla el color de acento."
- `skinControlsAccentHint`: "Puedes seguir cambiando entre modo claro y oscuro."

- [ ] **Step 2: Test de paridad**

Run: `npx vitest run src/i18n/messages.test.ts`
Expected: PASS.

- [ ] **Step 3: Añadir estado y guardado en BrandPanel**

En `BrandPanel`:
- Importar `DEFAULT_SKIN`, `type SkinId` desde `@/lib/skins`.
- `const [skin, setSkin] = useState<SkinId>(account?.skin ?? DEFAULT_SKIN);`
- Resetear skin en el `useEffect` que ya observa la cuenta.
- `dirty` incluye `skin !== (account?.skin ?? DEFAULT_SKIN)`.
- En `handleSave`, enviar `skin` en el body del PATCH.
- Añadir una sección de tarjetas de skin antes del nombre de cuenta, con dos botones `role="radio"` (Estándar / Dr-Spider), `aria-checked`, deshabilitados con `disabled`, y un texto de ayuda.
- Mostrar en la tarjeta Dr-Spider un preview visual con fondo de telaraña y la araña original (sin imágenes de Marvel).

- [ ] **Step 4: Aviso en AppearancePanel**

- Importar `useAuth`.
- Leer `const { account } = useAuth();` y `const hasBrandSkin = account?.skin && account.skin !== "default";`.
- Si `hasBrandSkin`, mostrar el aviso `skinControlsAccent` y ocultar el bloque de `THEMES`; mantener el selector de modo claro/oscuro.
- Si no, renderizar el selector de acentos como hoy.

- [ ] **Step 5: Verificación**

Run: `npm run typecheck`
Expected: sin errores.
Run: `npx vitest run src/i18n/messages.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/components/settings/brand-panel.tsx src/components/settings/appearance-panel.tsx messages/en.json messages/es.json messages/ko.json
git commit -m "feat(marca): selector de skin por cuenta"
```

### Task 3: Logo original y runtime de la skin

**Files:**
- Create: `src/components/skin/dr-spider-skin.tsx`
- Create: `public/skins/dr-spider/web-corner.svg`
- Create: `public/skins/dr-spider/logo.svg` (fuente original; se sube también al bucket)
- Modify: `src/app/(dashboard)/dashboard-shell.tsx`
- Modify: `src/app/globals.css`

**Interfaces:**
- Consumes: `account.skin`, `account.logo_url`.
- Produces: `<DrSpiderSkin />`, `data-skin="dr_spider"`, fondo de telaraña y cursor seguidor.

- [ ] **Step 1: Crear el logo y la telaraña originales**

Crear un logo SVG cuadrado con una araña caricatura original de ojos grandes y estetoscopio, sin máscara, sin traje y sin rasgos del personaje de Marvel. Paleta: rojo `#D62828`, azul `#1D4ED8`, crema `#FFF4E6` e ink. El logo debe leerse a 32 px (favicon) y conservar transparencia.

Crear `web-corner.svg`: líneas radiales y arcos en esquinas, `stroke` gris azulado, sin relleno, opacidad baja para fondo.

- [ ] **Step 2: Crear el componente cliente de skin**

```tsx
"use client";

import { useEffect, useRef } from "react";

export function DrSpiderSkin() {
  const spiderRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (!finePointer || reducedMotion) return;

    const node = spiderRef.current;
    if (!node) return;
    let frame = 0;
    let x = window.innerWidth / 2;
    let y = window.innerHeight / 2;
    let targetX = x;
    let targetY = y;

    const onMove = (event: PointerEvent) => {
      targetX = event.clientX;
      targetY = event.clientY;
      const target = event.target as Element | null;
      const overForm = target?.closest(
        "input, textarea, select, [contenteditable='true']",
      );
      node.style.opacity = overForm ? "0.25" : "0.92";
      node.style.visibility = "visible";
    };
    const onLeave = () => {
      node.style.visibility = "hidden";
    };
    const tick = () => {
      x += (targetX - x) * 0.18;
      y += (targetY - y) * 0.18;
      node.style.transform = `translate3d(${x - 17}px, ${y - 17}px, 0)`;
      frame = requestAnimationFrame(tick);
    };
    node.style.visibility = "hidden";
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -right-28 -top-28 size-[420px] bg-[url('/skins/dr-spider/web-corner.svg')] bg-contain bg-no-repeat opacity-40" />
        <div className="absolute -bottom-36 -left-32 size-[440px] rotate-180 bg-[url('/skins/dr-spider/web-corner.svg')] bg-contain bg-no-repeat opacity-30" />
      </div>
      <div
        ref={spiderRef}
        aria-hidden
        data-testid="dr-spider-cursor"
        className="pointer-events-none fixed left-0 top-0 z-50 hidden h-[34px] w-[34px] will-change-transform"
      >
        {/* SVG original de araña; no usar la máscara de Spider-Man */}
      </div>
    </>
  );
}
```

Completar el SVG del cursor con una araña original de ocho patas y ojos grandes.

- [ ] **Step 3: Montar la skin en el dashboard**

En `DashboardShellInner`:
- Leer `const { user, loading, account } = useAuth();`.
- `const skin = account?.skin ?? "default";`.
- Agregar un `useEffect` que ponga `document.documentElement.dataset.skin = skin` si `skin !== "default"`, y lo elimine en cleanup o al volver a `default`.
- Añadir `relative isolate` al `div` raíz del dashboard.
- Renderizar `{skin === "dr_spider" ? <DrSpiderSkin /> : null}` dentro del root.

- [ ] **Step 4: Tokens CSS**

En `src/app/globals.css`, añadir (después de los bloques de temas existentes):

```css
html[data-skin="dr_spider"] {
  --primary: oklch(0.60 0.24 25);
  --primary-foreground: oklch(0.985 0 0);
  --ring: oklch(0.60 0.24 25);
}
```

Verificar si los tokens reales usan también `--primary-text`/`--primary-soft`; si el tema no los define, agregar los que usen las clases de la app. La skin no debe modificar las variables de superficie (`--background`, `--card`, etc.).

- [ ] **Step 5: Verificación visual**

Run: `npm run typecheck`
Expected: sin errores.
Run: `npm run build`
Expected: build correcto.
Usar Playwright para iniciar sesión como admin, activar la skin y capturar escritorio, móvil y `prefers-reduced-motion`. Comprobar que no hay cursor en móvil/reduced-motion, que los clics funcionan y que no se cubren controles.

- [ ] **Step 6: Commit**

```bash
git add src/components/skin/dr-spider-skin.tsx public/skins/dr-spider src/app/\(dashboard\)/dashboard-shell.tsx src/app/globals.css
git commit -m "feat(marca): skin original Dr-Spider con fondo y cursor"
```

### Task 4: Aplicar migración y desplegar el código

**Files:** migration 047, deploy.

- [ ] **Step 1: Aplicar la migración 047 con el runner de pg**

Usar el patrón de `apply-migration-046.mjs` y `.db-url`; validar que la columna existe y que la restricción admite solo `default` y `dr_spider`.

- [ ] **Step 2: Verificar por REST**

`adminClient.from("accounts").select("id, skin").limit(3)`; las cuentas existentes deben leer `default`.

- [ ] **Step 3: Deploy**

Usar el UUID de la app wacrm en Coolify y `node deploy-now.mjs <uuid>`; esperar el deploy y verificar `https://crm.agencia737.com/login` con HTTP 200.

### Task 5: Crear el tenant, logo y datos de demo

**Files:** script privado de provisión (workspace), no commitear secretos.

- [ ] **Step 1: Crear usuario de auth**

Crear `demo.drspider@agencia737.com` con contraseña aleatoria, `email_confirm: true`, metadata `full_name: "Dr. Benjamín Garza de Luna"`. Leer el `account_id` desde `profiles`. Guardar email/password en `.wacrm-drspider-login.txt` fuera del repo.

- [ ] **Step 2: Configurar cuenta y marca**

Actualizar `accounts.name = "Dr-Spider Pediatría"`, `default_currency = "MXN"`, `skin = "dr_spider"`; asegurar que el perfil sea owner.

Subir el logo SVG original al bucket `branding` en `account-<id>/logo-dr-spider.svg`; actualizar `accounts.logo_url` a la URL pública. Verificar que el título quede `Dr-Spider Pediatría · CRM` y el favicon sea el logo.

- [ ] **Step 3: Sembrar agenda**

Crear recurso `Dr. Benjamín Garza de Luna` (`America/Mexico_City`), servicios `Consulta pediátrica` (30), `Control de niño sano` (20), `Valoración inicial` (40), 6 pacientes infantiles ficticios y 6 citas del 12 al 16 de enero de 2027. Aplicar el mismo patrón de `seed-clinica-vital.mjs`; no tocar los otros tenants.

- [ ] **Step 4: Verificar**

Contar por REST: 6 contactos, 6 citas, 3 servicios, 1 recurso; `accounts.skin = dr_spider`; logo y nombre correctos.

### Task 6: Provisionar el agente de voz `Ara`

- [ ] **Step 1: Provisionar**

Desde el CRM autenticado como owner/admin, usar `POST /api/voice/agent/provision` con:
- `agent_name: "Ara"`
- `clinic_name: "Dr-Spider Pediatría"`
- `timezone: "America/Mexico_City"`
- `language: "es-419"`
- `api_key`: la llave de voz existente (leerla de archivo privado, no imprimirla).

Si el agente ya tiene datos previos, actualizar en lugar de duplicar.

- [ ] **Step 2: Verificar**

Comprobar en Configuración → Voz que el agente es `Ara` y la clínica `Dr-Spider Pediatría`. Ejecutar una Llamada de prueba con paciente simulado/guion; verificar que la cita se crea, que el webhook genera resumen en español y que la cuenta suma 1 llamada y 1 conversación.

- [ ] **Step 3: Decidir data de la llamada**

Si la llamada de prueba deja datos, mantenerla solo si sirve para la demo; si no, limpiar el contacto, la cita, la llamada y la conversación asociados, dejando la base en 6/6.

### Task 7: QA de producción, docs, estado y push

- [ ] **Step 1: QA navegador**

Iniciar sesión con el login de agencia 737 del tenant; verificar título, favicon, logo, skin, Agenda y Ausencia de errores. Revisar escritorio y móvil; verificar que no hay fuga de skin en la cuenta demo B.

- [ ] **Step 2: QA de voz y datos**

Comprobar el agente, la llamada, el resumen y los conteos. Verificar que la cuenta principal y `Clínica Vital` conservaron sus datos.

- [ ] **Step 3: Tests del repo**

Run: `npm run typecheck`
Run: `npx vitest run`
Expected: suite con las 5 fallas preexistentes conocidas; registrar si cambia.

- [ ] **Step 4: Documentación**

Crear `docs/dr-spider.md` con:
- login de demo (sin contraseña),
- marca, skin, cómo activarla/desactivarla,
- datos de agenda,
- agente `Ara`,
- verificación y pendientes,
- nota de que el dominio se migra si el doctor compra.

Actualizar `DECISIONES.md` con la decisión del tenant/skin y `ESTADO-IMPLEMENTACION.md` con el estado final.

- [ ] **Step 5: Commit y push**

```bash
git add docs/dr-spider.md docs/superpowers/specs/2026-12-30-dr-spider-crm-design.md docs/superpowers/plans/2026-12-30-dr-spider-crm.md
git commit -m "docs(dr-spider): spec, plan y runbook del tenant personalizado"
git push origin main
```

Ajustar el commit de código y el de docs según corresponda. No incluir credenciales ni el logo de un tercero sin permiso.

---

**Nota de ejecución:** El login exterior sigue siendo el de agencia 737. Si el doctor compra, se añadirá después el dominio propio y, si se decide, el login con su marca; fuera de este plan.
