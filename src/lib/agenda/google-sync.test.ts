import { describe, expect, it } from 'vitest';

import {
  appointmentEventDescription,
  freshGoogleEventIdForAppointment,
  googleEventIdForAppointment,
} from './google-sync';

describe('appointmentEventDescription', () => {
  it('never exposes internal tools or platforms', () => {
    const text = appointmentEventDescription('Paciente con gripa, tos y congestión nasal.');
    expect(text).toContain('Cita confirmada.');
    expect(text).toContain('Notas: Paciente con gripa, tos y congestión nasal.');
    expect(text).not.toMatch(/wacrm|retell|zernio|supabase|openai|anthropic|\bmeta\b/i);
    expect(text).not.toMatch(/sincronizada con/i);
  });

  it('omits the notes block when there are no notes', () => {
    const text = appointmentEventDescription(null);
    expect(text).toContain('Cita confirmada.');
    expect(text).not.toContain('Notas:');
    expect(text).not.toContain('undefined');
  });
});

describe('googleEventIdForAppointment', () => {
  it('derives a stable, lowercase, 32-char Google event id from a UUID', () => {
    const id = 'DFB3E8ED-614E-4DA5-8C35-54043C2530DD';
    const eventId = googleEventIdForAppointment(id);
    expect(eventId).toBe('dfb3e8ed614e4da58c3554043c2530dd');
    expect(eventId).toHaveLength(32);
    expect(googleEventIdForAppointment(id)).toBe(eventId);
  });

  it('rejects values that cannot become a Google event id', () => {
    expect(() => googleEventIdForAppointment('abc')).toThrow();
  });

  it('creates a fresh id for a migration that cannot reuse an old tombstone', () => {
    const id = 'DFB3E8ED-614E-4DA5-8C35-54043C2530DD';
    const base = googleEventIdForAppointment(id);
    const fresh = freshGoogleEventIdForAppointment(id);
    expect(fresh.startsWith(base)).toBe(true);
    expect(fresh).toHaveLength(base.length + 16);
    expect(fresh).toMatch(/^[0-9a-f]+$/);
    expect(fresh).not.toBe(base);
  });
});
