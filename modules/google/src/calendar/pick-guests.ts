import type { CalendarEvent } from './types.ts';

export interface PickedGuests {
  // In the one form of an address, each once.
  readonly guests: readonly string[];

  // There is a guest whom nixie can't write as an address, or whom Google left out.
  readonly hasUnread: boolean;
}

export function pickGuests(event: Pick<CalendarEvent, 'guests' | 'isGuestLeftOut'>): PickedGuests {
  const addresses = event.guests.map((guest) => guest.address);

  return {
    guests: [...new Set(addresses.flatMap((address) => address ?? []))],
    hasUnread: event.isGuestLeftOut || addresses.includes(null),
  };
}
