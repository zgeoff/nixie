import type { EventFacts } from './event-facts.ts';
import { pickGuests } from './pick-guests.ts';
import type { CalendarEvent } from './types.ts';

export function toEventFacts(event: CalendarEvent, isOurs: boolean): EventFacts {
  const reached = pickGuests(event);

  return {
    calendarID: event.calendarID,
    eventID: event.eventID,
    title: event.title,
    start: event.start,
    end: event.end,
    location: event.location,
    notes: cutNotes(event.description),
    guests: [...reached.guests],
    hasUnreadGuest: reached.hasUnread,
    organizer: event.organizer,
    isOurs,
    isInvited: event.ownAnswer !== null,
    isCancelled: event.status === 'cancelled',
  };
}

// The most characters of an event's notes that nixie keeps for a card.
const MOST_KEPT_NOTES = 2000;

// The mark at the end says on a card that more notes follow, and tells them from notes that end there.
function cutNotes(notes: string): string {
  return notes.length > MOST_KEPT_NOTES ? `${notes.slice(0, MOST_KEPT_NOTES)} […]` : notes;
}
