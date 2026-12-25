import type { EventFacts } from './event-facts.ts';
import { toEventFacts } from './to-event-facts.ts';
import type { CalendarEvent } from './types.ts';

// What a change gives of the event that it wrote.
export interface ChangedEvent {
  readonly version: string;
  readonly facts: EventFacts;
  readonly link: string | null;
}

export function toChangedEvent(event: CalendarEvent, isOurs: boolean): ChangedEvent {
  return { version: event.etag, facts: toEventFacts(event, isOurs), link: event.link };
}
