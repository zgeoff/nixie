import { SendRefusedError } from '@heynixie/kernel';
import type { ChangeLine } from '../sends/build-google-change.ts';
import { collectReached } from './collect-reached.ts';
import { GUESTS_CHANGED } from './constants.ts';
import { isSamePeople } from './is-same-people.ts';
import { pickGuests } from './pick-guests.ts';
import type { CalendarEvent } from './types.ts';

// Refuses a change whose emails would reach anyone but those whom the rules let it reach, and says
// whether Google should email them.
export function checkReached(
  event: CalendarEvent,
  added: readonly string[],
  line: Pick<ChangeLine, 'destinations'>,
): 'all' | 'none' {
  const live = pickGuests(event);

  if (live.hasUnread || !isSamePeople(collectReached(live.guests, added), line.destinations)) {
    throw new SendRefusedError(GUESTS_CHANGED, { changed: 'nothing' });
  }

  return line.destinations.length === 0 ? 'none' : 'all';
}
