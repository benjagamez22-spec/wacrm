// Diagnóstico de solo lectura contra la API real de Zernio.
//
// Uso:  node --env-file=.env.local scripts/zernio-check.mjs
//
// Verifica el contrato de la API y el estado de la conexión SIN escribir nada:
//   - que la llave autentique
//   - los perfiles y su externalId (lo que hace falta para rutear el webhook)
//   - las cuentas conectadas y a qué perfil pertenecen
//   - la configuración del webhook: si existe, qué eventos cubre y si está activo
//
// Nunca imprime la llave ni el secreto completo.

const BASE = process.env.ZERNIO_BASE_URL ?? 'https://zernio.com/api/v1';
const KEY = process.env.ZERNIO_API_KEY;

if (!KEY) {
  console.error('Falta ZERNIO_API_KEY. Agrega la línea en .env.local y vuelve a correr.');
  process.exit(1);
}

const prefijo = KEY.slice(0, 3);
console.log(`llave: ${prefijo}… (${KEY.length} caracteres) ${prefijo === 'zrk' ? '— RECORTADA' : prefijo === 'sk_' ? '— completa' : ''}\n`);

async function pedir(ruta) {
  const url = `${BASE}${ruta}`;
  const inicio = Date.now();
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${KEY}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    const texto = await res.text();
    let cuerpo = null;
    try { cuerpo = texto ? JSON.parse(texto) : null; } catch { cuerpo = texto.slice(0, 300); }
    const ms = Date.now() - inicio;
    return { ok: res.ok, status: res.status, ms, cuerpo };
  } catch (error) {
    return { ok: false, status: 0, ms: Date.now() - inicio, cuerpo: String(error) };
  }
}

function linea(titulo) {
  console.log(`\n${'─'.repeat(60)}\n${titulo}\n${'─'.repeat(60)}`);
}

// ---------------------------------------------------------------- perfiles
linea('PERFILES  ·  GET /profiles');
const perfiles = await pedir('/profiles');
console.log(`HTTP ${perfiles.status} en ${perfiles.ms} ms`);
if (perfiles.ok) {
  const lista = perfiles.cuerpo?.profiles ?? [];
  console.log(`perfiles: ${lista.length}`);
  for (const p of lista) {
    const ext = p.externalId === null || p.externalId === undefined
      ? '*** externalId NULL — el ruteo multi-cliente NO funciona con este perfil ***'
      : `externalId: ${p.externalId}`;
    console.log(`  · ${p.name}  id=${p._id}  ${ext}${p.isDefault ? '  (Default)' : ''}`);
  }
} else {
  console.log(JSON.stringify(perfiles.cuerpo, null, 2));
}

// ---------------------------------------------------------------- cuentas
linea('CUENTAS CONECTADAS  ·  GET /accounts');
const cuentas = await pedir('/accounts');
console.log(`HTTP ${cuentas.status} en ${cuentas.ms} ms`);
if (cuentas.ok) {
  const lista = cuentas.cuerpo?.accounts ?? [];
  console.log(`cuentas: ${lista.length}`);
  for (const a of lista) {
    // Ojo: en /accounts `profileId` viene POBLADO ({_id,name,externalId});
    // en el webhook viene como string. Inconsistencia de Zernio entre endpoints.
    const p = a.profileId;
    const perfil = p && typeof p === 'object' ? `${p.name} (${p._id})` : String(p ?? '?');
    console.log(`  · ${a.platform}  @${a.username ?? '?'}  activa=${a.isActive}  perfil=${perfil}`);
  }
} else {
  console.log(JSON.stringify(cuentas.cuerpo, null, 2));
}

// ---------------------------------------------------------------- webhook
linea('WEBHOOKS  ·  GET /webhooks/settings');
const hooks = await pedir('/webhooks/settings');
console.log(`HTTP ${hooks.status} en ${hooks.ms} ms`);
if (hooks.ok) {
  const lista = hooks.cuerpo?.webhooks ?? [];
  console.log(`endpoints: ${lista.length}`);
  for (const w of lista) {
    const secreto = w.secret ? `presente (…${String(w.secret).slice(-4)})` : '*** AUSENTE ***';
    console.log(`  · ${w.name ?? '(sin nombre)'}  activo=${w.isActive}`);
    console.log(`      url: ${w.url}`);
    console.log(`      secreto: ${secreto}`);
    console.log(`      eventos: ${(w.events ?? []).join(', ') || '(ninguno)'}`);
    console.log(`      fallos: ${w.failureCount ?? 0}`);
  }
} else {
  console.log(JSON.stringify(hooks.cuerpo, null, 2));
}

// ---------------------------------------------------------------- resumen
linea('RESUMEN');
const problemas = [];
if (!perfiles.ok) problemas.push(`/profiles respondió ${perfiles.status}`);
if (!cuentas.ok) problemas.push(`/accounts respondió ${cuentas.status}`);
if (!hooks.ok) problemas.push(`/webhooks/settings respondió ${hooks.status}`);

const listaPerfiles = perfiles.ok ? (perfiles.cuerpo?.profiles ?? []) : [];
if (listaPerfiles.length && listaPerfiles.every((p) => !p.externalId)) {
  problemas.push('ningún perfil tiene externalId. NO es bloqueante: el webhook siempre trae profiles[0].id, así que el ruteo puede hacerse por ese id. externalId solo lo hace más cómodo y sirve para recuperar el perfil sin guardarlo.');
}

const listaHooks = hooks.ok ? (hooks.cuerpo?.webhooks ?? []) : [];
if (listaHooks.length && listaHooks.every((w) => !w.isActive)) {
  problemas.push('ningún webhook está activo');
}
const conFallos = listaHooks.filter((w) => (w.failureCount ?? 0) > 0);
for (const w of conFallos) {
  problemas.push(`el webhook "${w.name ?? w._id}" acumula ${w.failureCount} fallo(s) — revisa si su URL está viva`);
}
if (listaHooks.length > 1) {
  problemas.push(`hay ${listaHooks.length} webhooks suscritos: si más de uno responde al mismo mensaje, el cliente recibirá respuestas duplicadas`);
}

if (problemas.length === 0) {
  console.log('sin problemas detectados en la lectura.');
} else {
  for (const p of problemas) console.log(`⚠ ${p}`);
}

console.log('\nEsta comprobación solo hace GET. Para confirmar que la llave puede');
console.log('escribir hay que ejecutar una llamada POST (enviar mensaje o crear perfil).');
