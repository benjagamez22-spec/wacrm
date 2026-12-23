import { describe, expect, it } from 'vitest';
import {
  availabilityDates,
  isActiveAppointmentStatus,
  validateOfferForBooking,
  type AgendaOffer,
} from './rules';

describe('validateOfferForBooking', () => {
  const now = new Date('2026-12-23T15:00:00Z');
  const offer: AgendaOffer = {
    offerId: 'offer-1',
    accountId: 'account-a',
    resourceId: 'resource-1',
    service: 'Consulta',
    durationMin: 30,
    startsAt: '2026-12-24T15:00:00.000Z',
    endsAt: '2026-12-24T15:30:00.000Z',
    expiresAt: '2026-12-23T15:30:00.000Z',
  };

  it('accepts a matching, unexpired offer', () => {
    expect(
      validateOfferForBooking(offer, {
        accountId: 'account-a',
        offerId: 'offer-1',
        startsAt: '2026-12-24T15:00:00.000Z',
        now,
      })
    ).toEqual({ ok: true });
  });

  it('rejects a missing offer', () => {
    expect(
      validateOfferForBooking(null, {
        accountId: 'account-a',
        offerId: 'offer-1',
        startsAt: '2026-12-24T15:00:00.000Z',
        now,
      })
    ).toMatchObject({ ok: false, code: 'not_offered' });
  });

  it('rejects an offer that belongs to another account', () => {
    expect(
      validateOfferForBooking(offer, {
        accountId: 'account-b',
        offerId: 'offer-1',
        startsAt: '2026-12-24T15:00:00.000Z',
        now,
      })
    ).toMatchObject({ ok: false, code: 'not_offered' });
  });

  it('rejects a start time that was not the offered one', () => {
    expect(
      validateOfferForBooking(offer, {
        accountId: 'account-a',
        offerId: 'offer-1',
        startsAt: '2026-12-24T15:30:00.000Z',
        now,
      })
    ).toMatchObject({ ok: false, code: 'not_offered' });
  });

  it('rejects an expired offer', () => {
    expect(
      validateOfferForBooking(offer, {
        accountId: 'account-a',
        offerId: 'offer-1',
        startsAt: '2026-12-24T15:00:00.000Z',
        now: new Date('2026-12-23T15:31:00Z'),
      })
    ).toMatchObject({ ok: false, code: 'offer_expired' });
  });
});

describe('availabilityDates', () => {
  it('defaults to seven days from today in the business timezone', () => {
    // 02:00Z on the 23rd is still the 22nd in Mexico City.
    expect(
      availabilityDates({
        timezone: 'America/Mexico_City',
        now: new Date('2026-12-23T02:00:00Z'),
      })
    ).toEqual([
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
    ]);
  });

  it('uses a single day when date is given', () => {
    expect(
      availabilityDates({
        date: '2026-12-30',
        timezone: 'America/Mexico_City',
        now: new Date('2026-12-23T15:00:00Z'),
      })
    ).toEqual(['2026-12-30']);
  });

  it('accepts an explicit from/to window', () => {
    expect(
      availabilityDates({
        from: '2026-12-30',
        to: '2027-01-02',
        timezone: 'America/Mexico_City',
        now: new Date('2026-12-23T15:00:00Z'),
      })
    ).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });

  it('rejects an invalid date', () => {
    expect(() =>
      availabilityDates({
        date: '2026-02-30',
        timezone: 'America/Mexico_City',
        now: new Date('2026-12-23T15:00:00Z'),
      })
    ).toThrow(/fecha/i);
  });

  it('rejects a reversed range', () => {
    expect(() =>
      availabilityDates({
        from: '2026-12-30',
        to: '2026-12-29',
        timezone: 'America/Mexico_City',
        now: new Date('2026-12-23T15:00:00Z'),
      })
    ).toThrow(/rango/i);
  });

  it('rejects a window longer than 31 days', () => {
    expect(() =>
      availabilityDates({
        from: '2027-01-01',
        to: '2027-02-02',
        timezone: 'America/Mexico_City',
        now: new Date('2026-12-23T15:00:00Z'),
      })
    ).toThrow(/31/);
  });
});

describe('isActiveAppointmentStatus', () => {
  it('treats scheduled and rescheduled as occupying a slot', () => {
    expect(isActiveAppointmentStatus('scheduled')).toBe(true);
    expect(isActiveAppointmentStatus('rescheduled')).toBe(true);
  });

  it('treats cancelled, completed and no_show as free', () => {
    expect(isActiveAppointmentStatus('cancelled')).toBe(false);
    expect(isActiveAppointmentStatus('completed')).toBe(false);
    expect(isActiveAppointmentStatus('no_show')).toBe(false);
  });

  it('is false for unknown statuses', () => {
    expect(isActiveAppointmentStatus('whatever')).toBe(false);
  });
});
