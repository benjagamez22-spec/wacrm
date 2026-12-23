import { describe, expect, it } from 'vitest';

import { googleEventIdForAppointment } from './google-sync';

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
});
