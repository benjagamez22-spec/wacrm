# Autenticación

## Configuración de Supabase Auth

- **Site URL:** `https://crm.agencia737.com` (corregido desde `http://localhost:3000`).
- **Redirect URLs (URI Allow List):** `https://crm.agencia737.com/**` y `http://localhost:3000/**`.
- Sin esta configuración los enlaces de recuperación/confirmación que genera Supabase redirigían a `localhost:3000`, inaccesible desde el navegador del usuario.
- Los correos de Supabase (confirmación, recuperación) siguen usando las plantillas y asuntos en inglés del proyecto. El plan gratuito con el SMTP por defecto bloquea la edición de plantillas (`entitlement_required`): para traducirlas hace falta un plan de pago o configurar SMTP propio.

## Flujos

- **Login:** contraseña de Supabase; los errores comunes se mapean a mensajes en español.
- **Registro:** `emailRedirectTo` apunta a `/auth/callback?next=/dashboard` o, con invitación, a `/auth/callback?next=/join/<token>`.
- **Recuperación:** `/forgot-password` llama a `resetPasswordForEmail` con redirect a `/auth/callback?next=/reset-password`.
- **Callback:** `/auth/callback` canjea el código PKCE con el cliente de servidor, acepta fallback de `token_hash` de tipo `recovery`, valida que `next` sea una ruta interna y redirige. Si no hay sesión, `/reset-password` muestra el estado de enlace inválido/expirado.
- **Restablecimiento:** `/reset-password` acepta la sesión creada por el callback, actualiza la contraseña con `updateUser`, cierra la sesión y muestra confirmación. Como respaldo procesa tokens de recuperación en el hash de la URL (flujo implícito).
- **Invitaciones:** `/join/[token]` muestra el nombre de la cuenta, rol, vigencia, y permite aceptar o crear cuenta. No se auto-acepta sin interacción.

## Verificación

- `src/app/auth/callback/route.test.ts`: 6/6 pruebas de canje de código, error, `next` inválido y `token_hash`.
- Playwright con un enlace de recuperación real generado por la Admin API (flujo implícito): aparece el formulario en español y se validan los errores de coincidencia/longitud; no se actualizó la contraseña.
- El submit de registro se interceptó para verificar que `emailRedirectTo` apunta a `/auth/callback` con `/dashboard` y con `/join/<token>`; no se creó la cuenta.
- Prueba de invitación real (autenticado e invitado) y limpieza de la invitación temporal.
- Se corrigió `site_url` y `uri_allow_list` vía Management API de Supabase.

## Pendientes

- Traducir los correos de confirmación/recuperación de Supabase; requiere plan de pago o SMTP propio (el plan gratuito con SMTP por defecto bloquea la edición de plantillas).
- El canje PKCE completo con un correo real no se probó de extremo a extremo porque no hay acceso al buzón; la lógica del callback está cubierta por tests unitarios.
