import { buildFailure } from '../build-failure.ts';
import type { StandInRequest } from '../types.ts';
import { toEventJSON } from './to-event-json.ts';
import type { CalendarState, EventPlace, StoredEvent, StoredTime } from './types.ts';

const USUAL_EVENTS = 250;
const PAGE_TOKEN = 'page-';

// The events that end after timeMin and start before timeMax. A page can hold nothing and still name a
// next one.
export function listEvents(
  state: Pick<CalendarState, 'settings'>,
  request: Pick<StandInRequest, 'query'>,
  place: EventPlace,
): Response {
  const query = request.query;
  const isByStart = query.get('orderBy') === 'startTime';

  if (isByStart && query.get('singleEvents') !== 'true') {
    return buildFailure(400, 'invalid');
  }

  const fromMs = Date.parse(query.get('timeMin') ?? '');
  const toMs = Date.parse(query.get('timeMax') ?? '');
  const words = (query.get('q') ?? '').toLowerCase();

  const found = [...place.events.values()]
    .filter((event) => query.get('showDeleted') === 'true' || event.status !== 'cancelled')
    .filter((event) => Number.isNaN(fromMs) || toMillis(event.end) > fromMs)
    .filter((event) => Number.isNaN(toMs) || toMillis(event.start) < toMs)
    .filter((event) => readWords(event).includes(words))
    .toSorted((left, right) => (isByStart ? toMillis(left.start) - toMillis(right.start) : 0));

  const emptyPages = state.settings.emptyPages;
  const page = Number((query.get('pageToken') ?? `${PAGE_TOKEN}0`).slice(PAGE_TOKEN.length));
  const size = Number(query.get('maxResults') ?? USUAL_EVENTS);
  const start = (page - emptyPages) * size;
  const items = page < emptyPages ? [] : found.slice(start, start + size);
  const hasMore = page < emptyPages || start + size < found.length;

  return Response.json({
    kind: 'calendar#events',
    accessRole: place.role,
    items: items.map((event) => toEventJSON(event, place)),
    ...(hasMore ? { nextPageToken: `${PAGE_TOKEN}${String(page + 1)}` } : {}),
  });
}

function toMillis(time: StoredTime): number {
  const text = 'date' in time ? time.date : time.dateTime;

  return Date.parse(text);
}

function readWords(event: StoredEvent): string {
  return [event.summary, event.location, event.description].join(' ').toLowerCase();
}
