import type { EventPlace, StoredEvent } from './types.ts';

// An event as Google answers with it. self marks the entry of the calendar that the event is read from.
export function toEventJSON(
  event: StoredEvent,
  place: Pick<EventPlace, 'calendarID'>,
): Record<string, unknown> {
  const isSelf = (email: string): boolean => email.toLowerCase() === place.calendarID.toLowerCase();

  const guests = event.attendees.map((attendee) => ({
    responseStatus: 'needsAction',
    ...attendee,
    ...(isSelf(attendee.email) ? { self: true } : {}),
    ...(attendee.email === event.organizer ? { organizer: true } : {}),
  }));

  return {
    kind: 'calendar#event',
    id: event.id,
    etag: event.etag,
    status: event.status,
    htmlLink: `https://www.google.com/calendar/event?eid=${event.id}`,
    summary: event.summary,
    location: event.location,
    description: event.description,
    start: event.start,
    end: event.end,
    ...(event.organizer === null
      ? {}
      : {
          organizer: {
            email: event.organizer,
            ...(isSelf(event.organizer) ? { self: true } : {}),
          },
        }),
    ...(guests.length === 0 ? {} : { attendees: guests }),
    ...(event.hiddenGuests.length === 0 ? {} : { attendeesOmitted: true }),
    ...(Object.keys(event.privateProperties).length === 0
      ? {}
      : { extendedProperties: { private: event.privateProperties } }),
  };
}
