import { APIS_ORIGIN } from '../../constants.ts';
import { buildFailure } from '../build-failure.ts';
import type { StandInAnswer, StandInRequest } from '../types.ts';
import { getBook } from './get-book.ts';
import { insertEvent } from './insert-event.ts';
import { listEvents } from './list-events.ts';
import { patchEvent } from './patch-event.ts';
import { removeEvent } from './remove-event.ts';
import { toEventJSON } from './to-event-json.ts';
import type { CalendarState } from './types.ts';

const PREFIX = `${APIS_ORIGIN}/calendar/v3/`;

// The list of calendars, and the list, read, insert, patch and delete of events.
export function answerCalendar(
  state: CalendarState,
  request: StandInRequest,
): StandInAnswer | null {
  if (!request.address.startsWith(PREFIX)) {
    return null;
  }

  const path = request.address
    .slice(PREFIX.length)
    .split('/')
    .map((segment) => decodeURIComponent(segment));

  if (path.join('/') === 'users/me/calendarList' && request.method === 'GET') {
    return {
      permission: 'calendar-list',
      answer: () => Response.json({ items: getBook(state, request.account ?? '').calendars }),
    };
  }

  const [kind, calendar, events, eventID, ...rest] = path;

  return kind !== 'calendars' || calendar === undefined || events !== 'events' || rest.length > 0
    ? null
    : {
        permission: 'calendar',
        answer: () => answerEvents(state, request, { calendar, eventID }),
      };
}

interface AskedEvents {
  readonly calendar: string;

  // Undefined for the whole list.
  readonly eventID: string | undefined;
}

function answerEvents(state: CalendarState, request: StandInRequest, asked: AskedEvents): Response {
  const account = request.account ?? '';
  const calendarID = asked.calendar === 'primary' ? account : asked.calendar;
  const book = getBook(state, account);
  const role = book.calendars.find((one) => one.id === calendarID)?.accessRole;
  const events = book.events.get(calendarID);

  if (role === undefined || events === undefined) {
    return buildFailure(404, 'notFound');
  }

  if (request.method !== 'GET' && role !== 'owner' && role !== 'writer') {
    return buildFailure(403, 'requiredAccessLevel');
  }

  const place = { account, calendarID, role, events };

  if (asked.eventID === undefined) {
    return request.method === 'POST'
      ? insertEvent(state, request, place)
      : listEvents(state, request, place);
  }

  const event = events.get(asked.eventID);

  if (event === undefined) {
    return buildFailure(404, 'notFound');
  }

  if (request.method === 'GET') {
    return Response.json(toEventJSON(event, place));
  }

  return request.method === 'DELETE'
    ? removeEvent(state, request, { ...place, event })
    : patchEvent(state, request, { ...place, event });
}
