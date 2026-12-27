# Tipografía y estética

## Diagnóstico

- `Inter` era la única familia (vía `next/font/google`), un default poco distintivo para una app de producto.
- `Geist Mono` estaba referenciada por `--font-mono` pero no se cargaba; las horas, IDs y claves caían a la monoespaciada del sistema.
- El texto de acento (`--primary`) sobre superficies oscuras quedaba en ≈3.1:1 (AA exige 4.5:1), afectando enlaces, navegación activa, chips y deltas.
- Había 125 tamaños arbitrarios en 40 archivos (8.5, 9, 10, 10.5, 11, 11.5, 12.5, 13, 18 y 28 px); 110 de ellos por debajo de 12 px, usados en datos operativos (timestamps, badges, ejes, notas).
- La jerarquía mezclaba títulos de página en 24/700 y 24/600, títulos de tarjeta 16/500 y labels/diálogos con `leading-none`.

## Cambios aplicados

### Fuentes

- **Instrument Sans** como familia de interfaz y títulos (`--font-instrument-sans`).
- **Geist Mono** para horas, IDs y claves (`--font-geist-mono`, `preload: false`).
- `next/font/google` mantiene el auto-hospedaje de las fuentes en el build; no hay petición a Google en runtime.
- El título del navegador pasa a `737 Agency · CRM` y la descripción a español.

### Contraste

- Se añadió `--primary-text` y la utilidad `text-primary-text`.
- En modo oscuro se deriva con `color-mix(in oklch, var(--primary) 65%, white)`; en claro, con `…75%, black`. Los botones primarios conservan el `--primary` original.
- Se migraron 172 usos de `text-primary` (enlaces, iconos, navegación activa, chips, deltas) a `text-primary-text`.
- Se eliminaron 6 opacidades sobre `text-muted-foreground` (`/70`, etc.).

### Escala y jerarquía

- Los 125 tamaños arbitrarios se normalizaron a la escala de Tailwind: el texto por debajo de 12 px pasa a `text-xs`; 12.5–13 px a `text-sm`; 18 px a `text-lg`; 28 px a `text-3xl`; el botón `sm` deja `0.8rem` por `text-xs`.
- Títulos de página (`text-2xl`) y títulos de tarjeta/diálogo pasan a peso 600.
- `Label` y `DialogTitle` ya no usan `leading-none`.
- `h1`–`h3` usan `text-wrap: balance` y los párrafos `text-wrap: pretty`.
- Se conservan los temas claro/oscuro y los acentos Violeta, Esmeralda, Cobalto, Ámbar y Rosa.

## Verificación

- `npm run typecheck` limpio; suite 737/742 (las 5 fallas preexistentes).
- Playwright en producción: `Instrument Sans` y "Instrument Sans Fallback" en `body` y títulos; `Geist Mono` y su fallback en `.font-mono`; `document.title` = `737 Agency · CRM`.
- 16 vistas principales revisadas con Playwright en español; sin faltantes ni textos ingleses en los checks.
- Capturas de referencia: `ui-check/es-dashboard.png`, `ui-check/es-agenda.png`, `ui-check/es-settings.png`, `ui-check/agenda-settings.png`, `ui-check/manual-appointment-rescheduled.png`.

## Pendientes / límites

- Las descripciones de página siguen en 14 px; el rediseño no las subió a 16 px para no alterar la densidad existente.
- El header fijo repite el título de la página y ambos compiten como cabecera; unificarlo requiere rediseñar el shell, no solo la tipografía.
- Los labels de gráficos dentro de SVG pueden escalar con el contenedor; no se convirtieron a HTML superpuesto.
- El título del navegador y el favicon ya no dicen `wacrm`, pero todavía no siguen dinámicamente el nombre/logo de cada cuenta.
- No se creó `PRODUCT.md`/`DESIGN.md`; la afinidad de marca se infirió del código y de la marca 737 Agency.
