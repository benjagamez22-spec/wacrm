// Aceptación de las herramientas que usa Retell (payload {name, call, args}).
//
// Uso:
//   WACRM_BASE_URL=https://crm.agencia737.com \
//   WACRM_AGENDA_KEY_A=wacrm_live_... \
//   node scripts/voice-tools-e2e.mjs
//
// La key debe tener scopes agenda:read, agenda:write y knowledge:read.
// Crea y cancela una cita de prueba y deja un recado.

const BASE = (process.env.WACRM_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const key = process.env.WACRM_AGENDA_KEY_A;
if (!key) {
  console.error('Falta WACRM_AGENDA_KEY_A');
  process.exit(2);
}

const tz = 'America/Mexico_City';
let failures = 0;
function assert(cond, msg) {
  if (cond) console.log('✓', msg);
  else { failures++; console.error('✗', msg); }
}
async function post(path, body) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}
const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
const addDays = (d, n) => {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd) + n * 86400000).toISOString().slice(0, 10);
};
const phone = '+5255' + String(Date.now()).slice(-8);
const name = 'Paciente Voz E2E';
const call = {
  call_id: `call-tools-${Date.now()}`,
  agent_id: 'agent-tools-test',
  from_number: phone,
  to_number: '+13055550100',
  metadata: { name },
  retell_llm_dynamic_variables: {},
};
const wrap = (toolName, args) => ({ name: toolName, call, args });

const res = await post('/api/v1/agenda/availability', wrap('consultar_disponibilidad', { from: addDays(today, 1), to: addDays(today, 9), limit: 50 }));
assert(res.status === 200, 'consultar_disponibilidad (wrapper) responde 200');
const offer = res.json?.data?.offer_id;
const slots = res.json?.data?.slots ?? [];
assert(Boolean(offer) && slots.length > 0, 'devuelve offer_id y horarios');

const book = await post('/api/v1/agenda/appointments', wrap('agendar_cita', { offer_id: offer, starts_at: slots[0].starts_at, name, notes: 'Prueba wrapper Retell' }));
assert(book.status === 201, 'agendar_cita (wrapper) crea la cita (201) sin pasar phone');
assert(book.json?.data?.created_by === 'voice', 'la cita se marca created_by = voice');
assert(book.json?.data?.contact?.phone === phone.replace('+', ''), 'el contacto sale del from_number de la llamada');
const appointmentId = book.json?.data?.id;
assert(Boolean(appointmentId), 'la cita tiene id');

const lookup = await post('/api/v1/agenda/appointments/lookup', wrap('consultar_citas', {}));
assert(lookup.status === 200, 'consultar_citas (wrapper) responde 200');
assert((lookup.json?.data ?? []).some((a) => a.id === appointmentId), 'consultar_citas encuentra la cita por el teléfono de la llamada');

const avail2 = await post('/api/v1/agenda/availability', wrap('consultar_disponibilidad', { from: addDays(today, 1), to: addDays(today, 9), limit: 50 }));
const slot2 = (avail2.json?.data?.slots ?? [])[0];
assert(avail2.status === 200 && Boolean(slot2), 'segunda disponibilidad para reagendar');
const reschedule = await post('/api/v1/agenda/appointments/reschedule', wrap('reagendar_cita', { appointment_id: appointmentId, offer_id: avail2.json.data.offer_id, starts_at: slot2.starts_at }));
assert(reschedule.status === 200, 'reagendar_cita (wrapper) responde 200');
assert(reschedule.json?.data?.status === 'rescheduled' && reschedule.json?.data?.created_by === 'voice', 'la cita nueva queda rescheduled y created_by = voice');

const cancel = await post('/api/v1/agenda/appointments/cancel', wrap('cancelar_cita', { appointment_id: reschedule.json?.data?.id }));
assert(cancel.status === 200 && cancel.json?.data?.status === 'cancelled', 'cancelar_cita (wrapper) cancela la cita');

const message = await post('/api/v1/agenda/messages', wrap('tomar_recado', { name, text: 'Recado de prueba de las herramientas de voz' }));
assert(message.status === 201, 'tomar_recado (wrapper) responde 201');
assert(message.json?.data?.created_by === 'voice', 'el recado se marca created_by = voice');

const knowledge = await post('/api/v1/knowledge/search', wrap('buscar_conocimiento', { query: 'Horario de atención' }));
assert(knowledge.status === 200, 'buscar_conocimiento (wrapper) responde 200');
assert((knowledge.json?.data?.results ?? []).length > 0, 'la búsqueda en la base de conocimiento devuelve resultados');
console.log('resultados KB:', (knowledge.json?.data?.results ?? []).length, 'semantic:', knowledge.json?.data?.semantic);

console.log('');
if (failures === 0) console.log('✔ Herramientas de voz: wrapper Retell, teléfono de la llamada, reagenda, cancela, recado y KB.');
else console.error(`✘ ${failures} comprobaciones fallaron.`);
process.exit(failures === 0 ? 0 : 1);
