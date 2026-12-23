// Aceptación de F1 contra una instancia viva de wacrm.
//
// Uso:
//   WACRM_BASE_URL=https://crm.agencia737.com \
//   WACRM_AGENDA_KEY_A=... WACRM_AGENDA_KEY_B=... \
//   node scripts/agenda-e2e.mjs
//
// Crea citas reales con el teléfono de prueba +525512340001 en las
// cuentas cuyas API keys se pasan. La cuenta B debe ser distinta de A.

const BASE = (process.env.WACRM_BASE_URL || 'http://localhost:3100').replace(/\/$/, '');
const KEY_A = process.env.WACRM_AGENDA_KEY_A;
const KEY_B = process.env.WACRM_AGENDA_KEY_B;
if (!KEY_A || !KEY_B) {
  console.error('Faltan WACRM_AGENDA_KEY_A / WACRM_AGENDA_KEY_B');
  process.exit(2);
}

const PHONE_A = '+525512340001';
const PHONE_B = '+525512340002';
const TZ = 'America/Mexico_City';
let failures = 0;
function assert(condition, message) {
  if (condition) console.log('✓', message);
  else {
    failures++;
    console.error('✗', message);
  }
}

async function call(key, method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

function todayInTz() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
function addDays(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * 86400000).toISOString().slice(0, 10);
}

const from = todayInTz();
const to = addDays(from, 8);

// 1. Identidad de las dos cuentas
const meA = await call(KEY_A, 'GET', '/api/v1/me');
const meB = await call(KEY_B, 'GET', '/api/v1/me');
assert(meA.status === 200, 'GET /api/v1/me responde 200 con la key A');
assert(meB.status === 200, 'GET /api/v1/me responde 200 con la key B');
assert(
  meA.json?.data?.account?.id && meB.json?.data?.account?.id &&
    meA.json.data.account.id !== meB.json.data.account.id,
  'las cuentas A y B son distintas'
);

// 2. Configuración perezosa (recurso y servicio por defecto)
const resourcesA = await call(KEY_A, 'GET', '/api/v1/agenda/resources');
assert(resourcesA.status === 200, 'GET /agenda/resources responde 200');
const resourceA = resourcesA.json?.data?.resources?.[0];
const serviceA = resourcesA.json?.data?.services?.[0];
assert(Boolean(resourceA?.id), 'la cuenta A tiene un recurso por defecto');
assert(Boolean(serviceA?.name), 'la cuenta A tiene un servicio por defecto');

// 3. Disponibilidad y oferta
const availBody = { from, to, resource_id: resourceA.id, service: serviceA.name, limit: 50 };
const availA = await call(KEY_A, 'POST', '/api/v1/agenda/availability', availBody);
assert(availA.status === 200, 'POST /agenda/availability responde 200');
const slotsA = availA.json?.data?.slots ?? [];
const offerA = availA.json?.data?.offer_id;
assert(slotsA.length > 0, `hay horarios libres (${slotsA.length})`);
assert(Boolean(offerA), 'la disponibilidad devuelve un offer_id');

// 4. Agendar
const slot1 = slotsA[0];
const contactName = 'Ana Prueba Agenda';
const book = await call(KEY_A, 'POST', '/api/v1/agenda/appointments', {
  phone: PHONE_A,
  name: contactName,
  offer_id: offerA,
  starts_at: slot1.starts_at,
  notes: 'Cita de aceptación F1',
});
assert(book.status === 201, 'POST /agenda/appointments crea la cita (201)');
const appointment = book.json?.data;
assert(appointment?.status === 'scheduled', 'la cita queda con estado scheduled');
assert(appointment?.starts_at === slot1.starts_at, 'la cita guarda el horario ofrecido');
assert(appointment?.starts_at_local?.time === slot1.time, 'la cita devuelve la hora local del negocio');
const appointmentId = appointment?.id;
assert(Boolean(appointmentId), 'la cita tiene id');

// 5. El mismo hueco ya no se puede reservar dos veces
const duplicate = await call(KEY_A, 'POST', '/api/v1/agenda/appointments', {
  phone: '+525512340099',
  name: 'Otro Paciente',
  offer_id: offerA,
  starts_at: slot1.starts_at,
});
assert(duplicate.status === 409, 'reagendar/agendar el mismo hueco devuelve 409');

// 6. La cita aparece en la lista
const list = await call(
  KEY_A,
  'GET',
  `/api/v1/agenda/appointments?phone=${encodeURIComponent(PHONE_A)}&limit=100`
);
assert(list.status === 200, 'GET /agenda/appointments responde 200');
const found = (list.json?.data ?? []).find((a) => a.id === appointmentId);
assert(Boolean(found), 'la cita aparece en la lista por teléfono');
assert(found?.contact?.name === contactName, 'la lista incluye el contacto de la cita');

// 7. Reagendar con una oferta nueva (el hueco actual ya está ocupado)
const avail2 = await call(KEY_A, 'POST', '/api/v1/agenda/availability', availBody);
assert(avail2.status === 200, 'segunda consulta de disponibilidad responde 200');
const slots2 = (avail2.json?.data?.slots ?? []).filter(
  (s) => s.starts_at !== slot1.starts_at
);
const offer2 = avail2.json?.data?.offer_id;
assert(slots2.length > 0, 'hay horarios libres para reagendar');
const slot2 = slots2[0];
const reschedule = await call(
  KEY_A,
  'PATCH',
  `/api/v1/agenda/appointments/${appointmentId}`,
  { offer_id: offer2, starts_at: slot2.starts_at }
);
assert(reschedule.status === 200, 'PATCH /agenda/appointments/{id} reagenda (200)');
const moved = reschedule.json?.data;
assert(moved?.status === 'rescheduled', 'la cita nueva queda con estado rescheduled');
assert(moved?.id && moved.id !== appointmentId, 'reagendar crea una cita nueva y conserva la vieja');
assert(moved?.starts_at === slot2.starts_at, 'la cita nueva mueve el horario');

const list2 = await call(
  KEY_A,
  'GET',
  `/api/v1/agenda/appointments?phone=${encodeURIComponent(PHONE_A)}&limit=100`
);
const oldRow = (list2.json?.data ?? []).find((a) => a.id === appointmentId);
assert(oldRow?.status === 'cancelled', 'la cita vieja queda cancelada');
assert(
  (list2.json?.data ?? []).some((a) => a.id === moved.id && a.status === 'rescheduled'),
  'la cita nueva aparece en la lista'
);

// 8. Multitenencia: B no ve ni puede tocar las citas de A
const listB = await call(
  KEY_B,
  'GET',
  `/api/v1/agenda/appointments?phone=${encodeURIComponent(PHONE_A)}&limit=100`
);
assert(listB.status === 200, 'GET /agenda/appointments de B responde 200');
assert(
  (listB.json?.data ?? []).every((a) => a.id !== moved.id),
  'la cuenta B no ve las citas de A'
);
const resourcesB = await call(KEY_B, 'GET', '/api/v1/agenda/resources');
const resourceB = resourcesB.json?.data?.resources?.[0];
const serviceB = resourcesB.json?.data?.services?.[0];
const availB = await call(KEY_B, 'POST', '/api/v1/agenda/availability', {
  from,
  to,
  resource_id: resourceB?.id,
  service: serviceB?.name,
  limit: 50,
});
const slotB = availB.json?.data?.slots?.[0];
const offerB = availB.json?.data?.offer_id;
assert(Boolean(slotB && offerB), 'B tiene su propia disponibilidad');
const crossReschedule = await call(
  KEY_B,
  'PATCH',
  `/api/v1/agenda/appointments/${moved.id}`,
  { offer_id: offerB, starts_at: slotB.starts_at }
);
assert(crossReschedule.status === 404, 'B no puede reagendar una cita de A (404)');

// 9. Recado
const recado = await call(KEY_A, 'POST', '/api/v1/agenda/messages', {
  phone: PHONE_A,
  name: contactName,
  text: 'Favor de llamarme por la tarde',
});
assert(recado.status === 201, 'POST /agenda/messages guarda el recado (201)');
const messages = await call(
  KEY_A,
  'GET',
  `/api/v1/agenda/messages?phone=${encodeURIComponent(PHONE_A)}`
);
assert(messages.status === 200, 'GET /agenda/messages responde 200');
assert(
  (messages.json?.data ?? []).some((m) => m.text === 'Favor de llamarme por la tarde'),
  'el recado aparece en la lista'
);

// 10. Cancelar
const cancel = await call(
  KEY_A,
  'POST',
  `/api/v1/agenda/appointments/${moved.id}/cancel`
);
assert(cancel.status === 200, 'POST /agenda/appointments/{id}/cancel responde 200');
assert(cancel.json?.data?.status === 'cancelled', 'la cita queda cancelada');
const cancelAgain = await call(
  KEY_A,
  'POST',
  `/api/v1/agenda/appointments/${moved.id}/cancel`
);
assert(cancelAgain.status === 409, 'cancelar dos veces devuelve 409');

console.log('');
if (failures === 0) {
  console.log('✔ Aceptación F1 completa: agendar, listar, reagendar, cancelar, recado y multitenencia.');
  process.exit(0);
}
console.error(`✘ ${failures} comprobaciones fallaron.`);
process.exit(1);
