import type { CalendarEvent } from './types.ts';

// An entry in the list of guests as it goes back to Google, which works out self and organizer alone.
export function toSentEntry(
  entry: CalendarEvent['attendees'][number],
): Record<string, unknown> & { readonly email: string } {
  const { self, organizer, ...sent } = entry;

  return { ...sent, email: entry.email };
}
