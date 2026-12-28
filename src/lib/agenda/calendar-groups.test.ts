import { describe, expect, it } from 'vitest';
import { groupResourcesByCalendar } from './calendar-groups';

const resource = (id: string, calendar: string | null) => ({
  id,
  name: id,
  timezone: 'America/Mexico_City',
  google_calendar_id: calendar,
});

describe('groupResourcesByCalendar', () => {
  it('puts resources without a specific calendar in the default group', () => {
    const groups = groupResourcesByCalendar(
      [resource('default-1', null), resource('default-2', null), resource('own-1', 'calendar-b')],
      'calendar-a',
    );

    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      calendarId: 'calendar-a',
      isDefault: true,
    });
    expect(groups[0].resources.map((item) => item.id)).toEqual([
      'default-1',
      'default-2',
    ]);
    expect(groups[1].resources.map((item) => item.id)).toEqual(['own-1']);
  });

  it('keeps an empty default group when every resource has its own calendar', () => {
    const groups = groupResourcesByCalendar([resource('own-1', 'calendar-b')], 'calendar-a');

    expect(groups[0]).toMatchObject({
      calendarId: 'calendar-a',
      isDefault: true,
      resources: [],
    });
  });

  it('groups shared explicit calendars together, sorted after the default', () => {
    const groups = groupResourcesByCalendar(
      [resource('own-b', 'calendar-b'), resource('own-z', 'calendar-z'), resource('own-b-2', 'calendar-b')],
      'calendar-a',
    );

    expect(groups.map((group) => group.calendarId)).toEqual([
      'calendar-a',
      'calendar-b',
      'calendar-z',
    ]);
    expect(groups[1].resources.map((item) => item.id)).toEqual(['own-b', 'own-b-2']);
  });
});
