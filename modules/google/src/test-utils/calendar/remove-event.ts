import { buildFailure } from '../build-failure.ts';
import type { StandInRequest } from '../types.ts';
import { sendEmails } from './send-emails.ts';
import type { CalendarState, EventPlace, StoredEvent } from './types.ts';

// Cancels an event, which stays readable.
export function removeEvent(
  state: CalendarState,
  request: StandInRequest,
  place: EventPlace & { readonly event: StoredEvent },
): Response {
  const event = place.event;
  const expected = request.headers.get('if-match');

  if (event.status === 'cancelled') {
    return buildFailure(410, 'deleted');
  }

  if (expected !== null && expected !== event.etag) {
    return buildFailure(412, 'conditionNotMet');
  }

  event.status = 'cancelled';
  event.etag = state.makeEtag();

  if (event.organizer === place.calendarID) {
    sendEmails(state, request, {
      about: 'cancelled',
      eventID: event.id,
      to: event.attendees.map((attendee) => attendee.email),
    });
  }

  return new Response(null, { status: 204 });
}
