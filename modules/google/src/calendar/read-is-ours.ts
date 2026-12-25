import { toMailAddress } from '@heynixie/mail-text';
import { z } from 'zod';
import type { GoogleLine } from '../sends/types.ts';
import { toRefusedError } from '../wire/to-refused-error.ts';
import { buildEventsURL } from './build-events-url.ts';
import type { CalendarEvent } from './types.ts';

const roleSchema = z.object({ accessRole: z.string().optional() });

// Whether the account organizes the event. Google names a shared calendar itself as the organizer of
// its events, and those are the account's when it owns that calendar.
export async function readIsOurs(
  line: Pick<GoogleLine, 'address' | 'ask'>,
  event: Pick<CalendarEvent, 'calendarID' | 'organizer'>,
): Promise<boolean> {
  if (event.organizer === null || event.organizer !== toMailAddress(event.calendarID)) {
    return event.organizer === line.address;
  }

  const reply = await line.ask({
    url: buildEventsURL(event.calendarID),
    query: { maxResults: '1', fields: 'accessRole' },
  });

  if (reply.kind === 'refused') {
    throw toRefusedError(reply);
  }

  return roleSchema.safeParse(reply.body).data?.accessRole === 'owner';
}
