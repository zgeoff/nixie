import { z } from 'zod';
import { toReachedAddress } from '../addresses/to-reached-address.ts';
import { MARKS_KEY } from '../sends/constants.ts';
import { eventTime } from './event-time.ts';
import { isOwnEntry } from './is-own-entry.ts';
import type { CalendarEvent, EventAnswer } from './types.ts';

const optionalText = z.string().optional();
const time = z.object({ date: optionalText, dateTime: optionalText });
const person = z.object({ email: optionalText, self: z.boolean().optional() });
const attendee = z.looseObject({ ...person.shape, responseStatus: optionalText });
const privateProperties = z.record(z.string(), z.string());

const eventSchema = z.object({
  id: z.string().min(1),
  etag: z.string().default(''),
  status: optionalText,
  summary: z.string().default(''),
  location: z.string().default(''),
  description: z.string().default(''),
  htmlLink: optionalText,
  start: time.optional(),
  end: time.optional(),
  organizer: person.optional(),
  attendees: z.array(attendee).default([]),
  attendeesOmitted: z.boolean().default(false),
  extendedProperties: z.object({ private: privateProperties.optional() }).optional(),
});

export interface EventSource {
  readonly calendarID: string;

  // The account that reads it, in its one form.
  readonly address: string;
}

// An event out of Google's answer, or null for an answer that holds none.
export function parseEvent(body: unknown, source: EventSource): CalendarEvent | null {
  const parsed = eventSchema.safeParse(body);

  if (!parsed.success) {
    return null;
  }

  const event = parsed.data;

  const attendees = event.attendees.flatMap((entry) =>
    entry.email === undefined ? [] : [{ ...entry, email: entry.email }],
  );

  const own = event.attendees.find((entry) => isOwnEntry(entry, source.address));
  const shownOrganizer = event.organizer?.email ?? null;

  return {
    calendarID: source.calendarID,
    eventID: event.id,
    etag: event.etag,
    status:
      event.status === 'cancelled' || event.status === 'tentative' ? event.status : 'confirmed',
    title: event.summary,
    location: event.location,
    description: event.description,
    start: pickTime(event.start),
    end: pickTime(event.end),
    link: event.htmlLink ?? null,
    shownOrganizer,
    organizer: shownOrganizer === null ? null : toReachedAddress(shownOrganizer),
    guests: event.attendees
      .filter((entry) => !isOwnEntry(entry, source.address))
      .map((entry) => ({
        address: toReachedAddress(entry.email ?? ''),
        shown: entry.email ?? '',
        answer: pickAnswer(entry.responseStatus),
      })),
    isGuestLeftOut: event.attendeesOmitted,
    ownAnswer: own === undefined ? null : (pickAnswer(own.responseStatus) ?? 'needsAction'),
    attendees,
    marks: event.extendedProperties?.private?.[MARKS_KEY] ?? '',
  };
}

// Empty for an event that gives no time, such as one that was deleted long ago.
function pickTime(given: z.infer<typeof time> | undefined): string {
  const parsed = eventTime.safeParse(given?.dateTime ?? given?.date);

  return parsed.success ? parsed.data : '';
}

function pickAnswer(status: string | undefined): EventAnswer | null {
  return status === 'accepted' ||
    status === 'declined' ||
    status === 'needsAction' ||
    status === 'tentative'
    ? status
    : null;
}
