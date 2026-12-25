import type { WriteTx } from '@heynixie/kernel';
import { writeSeen } from '../items/write-seen.ts';
import type { GoogleScope } from '../types.ts';
import { EVENT_SUBJECT_TYPE } from './constants.ts';
import type { EventFacts } from './event-facts.ts';

export interface SeenEvent {
  readonly accountID: string;

  // Google's tag of the event as it is now.
  readonly version: string;
  readonly facts: EventFacts;
}

// Keeps what a card needs of an event, and returns the event's ID.
export function writeSeenEvent(
  tx: WriteTx<GoogleScope>,
  event: SeenEvent,
  keepSeenMs: number,
): Promise<string> {
  return writeSeen(
    tx,
    {
      type: EVENT_SUBJECT_TYPE,
      accountID: event.accountID,
      googleID: `${event.facts.calendarID}/${event.facts.eventID}`,
      version: event.version,
      facts: { ...event.facts },
    },
    keepSeenMs,
  );
}
