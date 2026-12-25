import { parseStored } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { SEEN_KIND } from '../constants.ts';
import type { SettledItem } from '../sends/settled-item.ts';
import { eventFacts } from './event-facts.ts';
import type { EventFacts } from './event-facts.ts';

// What nixie kept of the event that a call names.
export function parseEventFacts(item: SettledItem | null): EventFacts {
  invariant(item !== null, 'the call names an event');

  return parseStored(SEEN_KIND, eventFacts, item.facts);
}
