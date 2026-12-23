import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TIMEZONE,
  DEFAULT_WORK_HOURS,
  addDays,
  dateRange,
  formatLocalDateTime,
  localDateTimeToUtc,
  resolveService,
  selectOfferSlots,
  slotsForDay,
  validateWorkHours,
  type AgendaService,
  type Slot,
} from './schedule';

const TZ = 'America/Mexico_City';

describe('timezone helpers', () => {
  it('converts a local Mexico City time to UTC', () => {
    expect(localDateTimeToUtc('2026-12-23', '09:00', TZ).toISOString()).toBe(
      '2026-12-23T15:00:00.000Z'
    );
  });

  it('formats a UTC instant in the business timezone', () => {
    expect(
      formatLocalDateTime(new Date('2026-12-23T15:00:00Z'), TZ)
    ).toEqual({ date: '2026-12-23', time: '09:00', weekday: 3 });
  });

  it('handles a DST timezone in winter and summer', () => {
    expect(
      localDateTimeToUtc('2026-01-15', '09:00', 'America/New_York').toISOString()
    ).toBe('2026-01-15T14:00:00.000Z');
    expect(
      localDateTimeToUtc('2026-07-15', '09:00', 'America/New_York').toISOString()
    ).toBe('2026-07-15T13:00:00.000Z');
  });
});

describe('date helpers', () => {
  it('adds days across month boundaries', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });

  it('builds an inclusive date range', () => {
    expect(dateRange('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });
});

describe('slotsForDay', () => {
  const base = {
    timezone: TZ,
    workHours: [{ day: 3, start: '09:00', end: '11:00' }],
    durationMin: 30,
    slotStepMin: 30,
    minNoticeMin: 0,
    now: new Date('2026-12-23T06:00:00Z'),
  };

  it('lists every free slot in order', () => {
    const slots = slotsForDay({ ...base, date: '2026-12-23', busy: [] });
    expect(slots.map((s) => s.localTime)).toEqual([
      '09:00',
      '09:30',
      '10:00',
      '10:30',
    ]);
    expect(slots[0].startsAt).toBe('2026-12-23T15:00:00.000Z');
    expect(slots[0].localDate).toBe('2026-12-23');
  });

  it('drops slots that overlap a busy interval', () => {
    const slots = slotsForDay({
      ...base,
      date: '2026-12-23',
      busy: [
        {
          startsAt: '2026-12-23T15:30:00Z',
          endsAt: '2026-12-23T16:00:00Z',
        },
      ],
    });
    expect(slots.map((s) => s.localTime)).toEqual(['09:00', '10:00', '10:30']);
  });

  it('respects the minimum notice window', () => {
    const slots = slotsForDay({
      ...base,
      date: '2026-12-23',
      minNoticeMin: 30,
      now: new Date('2026-12-23T15:20:00Z'),
      busy: [],
    });
    expect(slots.map((s) => s.localTime)).toEqual(['10:00', '10:30']);
  });

  it('returns nothing on a closed weekday', () => {
    expect(
      slotsForDay({ ...base, date: '2026-12-24', busy: [] })
    ).toEqual([]);
  });

  it('supports split shifts and multiple ranges on the same day', () => {
    const slots = slotsForDay({
      ...base,
      date: '2026-12-23',
      workHours: [
        { day: 3, start: '09:00', end: '10:00' },
        { day: 3, start: '16:00', end: '17:00' },
      ],
      busy: [],
    });
    expect(slots.map((s) => s.localTime)).toEqual([
      '09:00',
      '09:30',
      '16:00',
      '16:30',
    ]);
  });
});

describe('selectOfferSlots', () => {
  const slot = (date: string, time: string): Slot => {
    const start = localDateTimeToUtc(date, time, TZ);
    return {
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 30 * 60000).toISOString(),
      localDate: date,
      localTime: time,
      weekday: formatLocalDateTime(start, TZ).weekday,
    };
  };
  const day1 = ['09:00', '10:00', '11:00'].map((t) => slot('2026-12-23', t));
  const day2 = ['09:00', '10:00', '11:00'].map((t) => slot('2026-12-24', t));
  const all = [...day1, ...day2];

  it('spreads the selected slots across days when no time is preferred', () => {
    expect(
      selectOfferSlots(all, 3).map((s) => `${s.localDate} ${s.localTime}`)
    ).toEqual([
      '2026-12-23 09:00',
      '2026-12-23 10:00',
      '2026-12-24 09:00',
    ]);
  });

  it('picks the slots closest to a preferred time', () => {
    const mixed = [
      slot('2026-12-23', '09:00'),
      slot('2026-12-23', '11:00'),
      slot('2026-12-23', '16:00'),
      slot('2026-12-23', '17:00'),
    ];
    expect(
      selectOfferSlots(mixed, 2, '15:30').map((s) => s.localTime)
    ).toEqual(['16:00', '17:00']);
  });

  it('returns all slots when the limit is larger than the list', () => {
    expect(selectOfferSlots(day1, 10)).toHaveLength(3);
  });
});

describe('resolveService', () => {
  const catalog: AgendaService[] = [
    { id: '1', name: 'Consulta pediátrica', durationMin: 30 },
    { id: '2', name: 'Control', durationMin: 20 },
  ];

  it('matches ignoring case and accents', () => {
    expect(resolveService('consulta pediatrica', catalog)).toEqual({
      name: 'Consulta pediátrica',
      durationMin: 30,
    });
  });

  it('matches a contained word', () => {
    expect(resolveService('pediatrica', catalog).name).toBe(
      'Consulta pediátrica'
    );
  });

  it('returns the first service when none is requested', () => {
    expect(resolveService('', catalog).name).toBe('Consulta pediátrica');
  });

  it('falls back to the requested name and 30 minutes when nothing matches', () => {
    expect(resolveService('Vacuna', catalog)).toEqual({
      name: 'Vacuna',
      durationMin: 30,
    });
  });

  it('does not guess when two services share the same best word match', () => {
    const ambiguous: AgendaService[] = [
      { id: '1', name: 'Limpieza profunda', durationMin: 45 },
      { id: '2', name: 'Revision ocular', durationMin: 20 },
    ];
    expect(resolveService('profunda revision', ambiguous)).toEqual({
      name: 'profunda revision',
      durationMin: 30,
    });
  });

  it('uses the default service when the catalog is empty', () => {
    expect(resolveService('', [])).toEqual({
      name: 'Consulta',
      durationMin: 30,
    });
  });
});

describe('validateWorkHours', () => {
  it('keeps only well-formed ranges with end after start', () => {
    const input = [
      { day: 3, start: '09:00', end: '11:00' },
      { day: 7, start: '09:00', end: '11:00' },
      { day: 3, start: '11:00', end: '09:00' },
      { day: 3, start: '9:00', end: '11:00' },
    ];
    expect(validateWorkHours(input)).toEqual([
      { day: 3, start: '09:00', end: '11:00' },
    ]);
  });

  it('returns an empty list for non-array input', () => {
    expect(validateWorkHours(null)).toEqual([]);
    expect(validateWorkHours('weekdays')).toEqual([]);
  });
});

describe('defaults', () => {
  it('uses Mexico City and a Monday-to-Saturday week', () => {
    expect(DEFAULT_TIMEZONE).toBe('America/Mexico_City');
    expect(DEFAULT_WORK_HOURS.map((r) => r.day)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
