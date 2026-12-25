export type EventAnswer = 'accepted' | 'declined' | 'needsAction' | 'tentative';

export interface EventGuest {
  // In its one form, or null when nixie can't write it as an address.
  readonly address: string | null;

  // As Google gives it.
  readonly shown: string;
  readonly answer: EventAnswer | null;
}

// Where an event is: Google's own IDs. calendarID is primary for the account's own calendar.
export interface EventPlace {
  readonly calendarID: string;
  readonly eventID: string;
}

export interface CalendarEvent extends EventPlace {
  readonly etag: string;
  readonly status: 'cancelled' | 'confirmed' | 'tentative';
  readonly title: string;
  readonly location: string;
  readonly description: string;

  // RFC 3339 with an offset, or a date for a whole day, whose end is the day after the last.
  readonly start: string;
  readonly end: string;
  readonly link: string | null;

  // As Google gives it, and in its one form.
  readonly shownOrganizer: string | null;
  readonly organizer: string | null;

  // Everyone but the account itself.
  readonly guests: readonly EventGuest[];

  // Google left some of the guests out.
  readonly isGuestLeftOut: boolean;

  // The account's own answer, or null when it is no guest of the event.
  readonly ownAnswer: EventAnswer | null;

  // The entries as Google gives them, because a change sends the whole list back.
  readonly attendees: readonly Readonly<Record<string, unknown> & { email: string }>[];

  // The marks of nixie's latest changes, or empty.
  readonly marks: string;
}
