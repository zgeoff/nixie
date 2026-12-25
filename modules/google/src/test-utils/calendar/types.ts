import type { StandInAPI } from '../types.ts';

export type StoredTime = { readonly date: string } | { readonly dateTime: string };

export interface StoredAttendee {
  readonly email: string;
  readonly responseStatus?: string | undefined;
  readonly comment?: string | undefined;
  readonly additionalGuests?: number | undefined;
}

export interface StoredEvent {
  readonly id: string;
  etag: string;
  status: 'confirmed' | 'cancelled';
  summary?: string | undefined;
  location?: string | undefined;
  description?: string | undefined;
  start: StoredTime;
  end: StoredTime;
  organizer: string | null;
  attendees: readonly StoredAttendee[];

  // Google leaves these out of what it answers, and says that it did.
  hiddenGuests: readonly string[];
  privateProperties: Readonly<Record<string, string>>;
}

export interface SeededEvent extends Partial<
  Pick<StoredEvent, 'attendees' | 'hiddenGuests' | 'privateProperties' | 'status'>
> {
  readonly id: string;
  readonly summary?: string;
  readonly location?: string;
  readonly description?: string;

  // RFC 3339, or a date for a whole day.
  readonly start: string;
  readonly end: string;

  // The account that the calendar belongs to when left out, and null for an event with none.
  readonly organizer?: string | null;
}

export interface StoredCalendar {
  readonly id: string;
  readonly summary: string;
  readonly accessRole: 'freeBusyReader' | 'reader' | 'writer' | 'owner';
  readonly timeZone: string;
  readonly primary?: true;
}

export interface SentEmail {
  readonly to: string;
  readonly eventID: string;
  readonly about: 'invited' | 'changed' | 'cancelled' | 'answered';
}

// The Google Calendar of every account.
export interface StandInCalendar {
  readonly api: StandInAPI;

  // Each mail that Google sent about an event, in order.
  readonly emails: readonly SentEmail[];

  // The first pages of each list that hold nothing and name a next one.
  readonly settings: { emptyPages: number };

  // Adds a calendar to the account's list, beside its own one.
  readonly addCalendar: (account: string, calendar: StoredCalendar) => void;

  // Puts an event in a calendar of the account: its own one when calendarID is left out.
  readonly seed: (account: string, event: SeededEvent, calendarID?: string) => void;
  readonly getEvent: (account: string, eventID: string, calendarID?: string) => StoredEvent;

  // Changes an event as somebody does in Google Calendar, which gives it a new etag.
  readonly change: (
    account: string,
    eventID: string,
    changes: Partial<Omit<StoredEvent, 'etag' | 'id'>>,
    calendarID?: string,
  ) => void;
  readonly listEvents: (account: string, calendarID?: string) => readonly StoredEvent[];
}

export interface CalendarBook {
  readonly calendars: StoredCalendar[];

  // The events of each calendar, by its ID.
  readonly events: Map<string, Map<string, StoredEvent>>;
}

// Where a request about events goes: a calendar of the account that asks.
export interface EventPlace {
  readonly account: string;
  readonly calendarID: string;
  readonly role: StoredCalendar['accessRole'];
  readonly events: Map<string, StoredEvent>;
}

export interface CalendarState {
  readonly books: Map<string, CalendarBook>;
  readonly emails: SentEmail[];
  readonly settings: { emptyPages: number };
  readonly makeEtag: () => string;
}
