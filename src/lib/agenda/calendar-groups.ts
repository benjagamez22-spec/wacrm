export interface CalendarResource {
  id: string;
  name: string;
  timezone: string;
  google_calendar_id: string | null;
  is_active?: boolean;
}

export interface CalendarGroup {
  calendarId: string;
  resources: CalendarResource[];
  isDefault: boolean;
}

/**
 * Split resources into the account-default calendar group and one group
 * per explicitly assigned Google calendar. Every resource belongs to
 * exactly one group, so the same event cannot be missed or applied twice.
 */
export function groupResourcesByCalendar(
  resources: CalendarResource[],
  defaultCalendarId: string
): CalendarGroup[] {
  const groups = new Map<string, CalendarResource[]>();
  const add = (calendarId: string, resource: CalendarResource) => {
    const group = groups.get(calendarId);
    if (group) group.push(resource);
    else groups.set(calendarId, [resource]);
  };

  for (const resource of resources) {
    add(resource.google_calendar_id ?? defaultCalendarId, resource);
  }

  const explicit = [...groups.entries()]
    .filter(([calendarId]) => calendarId !== defaultCalendarId)
    .sort(([a], [b]) => a.localeCompare(b));

  return [
    {
      calendarId: defaultCalendarId,
      resources: groups.get(defaultCalendarId) ?? [],
      isDefault: true,
    },
    ...explicit.map(([calendarId, groupResources]) => ({
      calendarId,
      resources: groupResources,
      isDefault: false,
    })),
  ];
}
