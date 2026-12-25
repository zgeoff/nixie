import type { EventFacts } from './event-facts.ts';
import type { ShownEvent } from './shown-event.ts';
import { toEventFacts } from './to-event-facts.ts';
import type { CalendarEvent } from './types.ts';

// What a read gives of an event: what the assistant sees, and what nixie keeps.
export interface FoundEvent {
  readonly shown: ShownEvent;
  readonly version: string;
  readonly facts: EventFacts;
}

export function toFoundEvent(event: CalendarEvent, isOurs: boolean): FoundEvent {
  return {
    shown: {
      title: event.title,
      start: event.start,
      end: event.end,
      isAllDay: event.start !== '' && !event.start.includes('T'),
      location: event.location,
      organizer: event.shownOrganizer,
      guests: event.guests.map((guest) => ({
        address: guest.address ?? guest.shown,
        answer: guest.answer,
      })),
      hasMoreGuests: event.isGuestLeftOut,
      yourAnswer: event.ownAnswer,
      status: event.status,
      link: event.link,
    },
    version: event.etag,
    facts: toEventFacts(event, isOurs),
  };
}
