import { buildFailure } from '../build-failure.ts';
import type { StandInRequest } from '../types.ts';
import { eventBody } from './event-body.ts';
import { mergeEventTime } from './merge-event-time.ts';
import { mergePrivateProperties } from './merge-private-properties.ts';
import { sendEmails } from './send-emails.ts';
import { toEventJSON } from './to-event-json.ts';
import type { CalendarState, EventPlace, StoredEvent } from './types.ts';

// Makes an event under the ID that the caller chose. The ID of an event that was cancelled stays taken.
export function insertEvent(
  state: CalendarState,
  request: StandInRequest,
  place: EventPlace,
): Response {
  const parsed = eventBody.safeParse(JSON.parse(request.body));

  if (!parsed.success) {
    return buildFailure(400, 'invalid');
  }

  const body = parsed.data;

  if (body.start === undefined || body.end === undefined) {
    return buildFailure(400, 'required');
  }

  const start = mergeEventTime({}, body.start);
  const end = mergeEventTime({}, body.end);

  if (start === null || end === null) {
    return buildFailure(400, 'invalid');
  }

  if (body.id === undefined || !/^[a-v0-9]{5,1024}$/u.test(body.id)) {
    return buildFailure(400, 'invalid');
  }

  if (place.events.has(body.id)) {
    return buildFailure(409, 'duplicate');
  }

  const event: StoredEvent = {
    id: body.id,
    etag: state.makeEtag(),
    status: 'confirmed',
    summary: body.summary,
    location: body.location,
    description: body.description,
    start,
    end,
    organizer: place.calendarID,
    attendees: body.attendees ?? [],
    hiddenGuests: [],
    privateProperties: mergePrivateProperties({}, body.extendedProperties?.private ?? {}),
  };

  place.events.set(body.id, event);

  sendEmails(state, request, {
    about: 'invited',
    eventID: event.id,
    to: event.attendees.map((attendee) => attendee.email),
  });

  return Response.json(toEventJSON(event, place));
}
