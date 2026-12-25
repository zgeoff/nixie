import { SendRefusedError } from '@heynixie/kernel';
import type { GoogleLine } from '../sends/types.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { buildEventsURL } from './build-events-url.ts';
import { parseEvent } from './parse-event.ts';
import type { CalendarEvent, EventPlace } from './types.ts';

// The event as Google holds it now, or null once Google no longer has it.
export async function readEvent(
  line: Pick<GoogleLine, 'address' | 'ask'>,
  place: EventPlace,
): Promise<CalendarEvent | null> {
  const reply = await line.ask({ url: buildEventsURL(place.calendarID, place.eventID) });

  if (reply.kind === 'refused') {
    if (reply.status === 404 || reply.status === 410) {
      return null;
    }

    throw toRefusedError(reply);
  }

  const event = parseEvent(reply.body, { calendarID: place.calendarID, address: line.address });

  if (event === null) {
    throw new SendRefusedError('Google answered with no event.', {
      changed: 'nothing',
      canClear: true,
    });
  }

  return event;
}
