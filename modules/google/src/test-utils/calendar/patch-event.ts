import { toExactOptional } from '@zgeoff/std';
import { buildFailure } from '../build-failure.ts';
import type { StandInRequest } from '../types.ts';
import { eventBody } from './event-body.ts';
import { mergeEventTime } from './merge-event-time.ts';
import { mergePrivateProperties } from './merge-private-properties.ts';
import { sendEmails } from './send-emails.ts';
import { toEventJSON } from './to-event-json.ts';
import type { CalendarState, EventPlace, StoredAttendee, StoredEvent } from './types.ts';

// Changes the fields that the caller gives, and merges a start and an end part by part. A list of
// attendees replaces the whole list, unless it says that some are left out. Only the organizer changes
// more than an answer.
export function patchEvent(
  state: CalendarState,
  request: StandInRequest,
  place: EventPlace & { readonly event: StoredEvent },
): Response {
  const event = place.event;
  const expected = request.headers.get('if-match');

  if (expected !== null && expected !== event.etag) {
    return buildFailure(412, 'conditionNotMet');
  }

  const parsed = eventBody.safeParse(JSON.parse(request.body));

  if (!parsed.success) {
    return buildFailure(400, 'invalid');
  }

  const { id, attendees, attendeesOmitted, extendedProperties, ...fields } = parsed.data;
  const isOrganizer = event.organizer === place.calendarID;

  if (!isOrganizer && Object.keys(toExactOptional(fields)).length > 0) {
    return buildFailure(403, 'forbiddenForNonOrganizer');
  }

  const start = mergeEventTime(event.start, fields.start ?? {});
  const end = mergeEventTime(event.end, fields.end ?? {});

  if (start === null || end === null) {
    return buildFailure(400, 'invalid');
  }

  const before = event.attendees;

  if (attendees !== undefined) {
    event.attendees = attendeesOmitted === true ? mergeAttendees(before, attendees) : attendees;

    // The list came whole, so whoever Google had left out is gone.
    if (attendeesOmitted !== true) {
      event.hiddenGuests = [];
    }
  }

  Object.assign(event, toExactOptional(fields), {
    start,
    end,
    etag: state.makeEtag(),
    privateProperties: mergePrivateProperties(
      event.privateProperties,
      extendedProperties?.private ?? {},
    ),
  });

  sendEmails(state, request, {
    about: isOrganizer ? 'changed' : 'answered',
    eventID: event.id,
    to: isOrganizer
      ? [...before, ...event.attendees].map((attendee) => attendee.email)
      : [event.organizer].flatMap((organizer) => organizer ?? []),
  });

  return Response.json(toEventJSON(event, place));
}

function mergeAttendees(
  stored: readonly StoredAttendee[],
  given: readonly StoredAttendee[],
): StoredAttendee[] {
  return stored.map((attendee) => given.find((one) => one.email === attendee.email) ?? attendee);
}
