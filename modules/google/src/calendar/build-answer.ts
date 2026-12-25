import { isOwnEntry } from './is-own-entry.ts';
import { toSentEntry } from './to-sent-entry.ts';
import type { CalendarEvent } from './types.ts';

// The list of guests with the account's own answer set, and every other entry as it came. When Google
// left some out, only the own entry goes, and the change says so, or the others would be taken off.
export function buildAnswer(
  event: Pick<CalendarEvent, 'attendees' | 'isGuestLeftOut'>,
  address: string,
  answer: string,
): Record<string, unknown> {
  const attendees = event.attendees.flatMap((entry) => {
    const sent = toSentEntry(entry);

    if (isOwnEntry(entry, address)) {
      return [Object.assign(sent, { responseStatus: answer })];
    }

    return event.isGuestLeftOut ? [] : [sent];
  });

  return { attendees, ...(event.isGuestLeftOut ? { attendeesOmitted: true } : {}) };
}
