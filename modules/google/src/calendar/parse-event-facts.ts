import { parseStored } from '@heynixie/kernel';
import { SEEN_KIND } from '../constants.ts';
import { getNamedItem } from '../sends/get-named-item.ts';
import type { SettledItem } from '../sends/settled-item.ts';
import { eventFacts } from './event-facts.ts';
import type { EventFacts } from './event-facts.ts';

// What nixie kept of the event that a call names.
export function parseEventFacts(item: SettledItem | null): EventFacts {
  return parseStored(SEEN_KIND, eventFacts, getNamedItem(item).facts);
}
