import invariant from 'tiny-invariant';
import { answerCalendar } from './answer-calendar.ts';
import { getBook } from './get-book.ts';
import type { CalendarState, StandInCalendar, StoredEvent, StoredTime } from './types.ts';

// The Calendar API of the stand-in, with a book of calendars for each account. An event lives in one
// calendar of one account, so a guest's own copy is another event.
export function createStandInCalendar(): StandInCalendar {
  const made = { etags: 0 };

  const state: CalendarState = {
    books: new Map(),
    emails: [],
    settings: { emptyPages: 0 },
    makeEtag: () => {
      made.etags += 1;

      return `"etag-${String(made.etags)}"`;
    },
  };

  const getEvent = (account: string, eventID: string, calendarID = account): StoredEvent => {
    const event = getBook(state, account).events.get(calendarID)?.get(eventID);

    invariant(event !== undefined, `the calendar holds ${eventID}`);

    return event;
  };

  return {
    api: (request) => answerCalendar(state, request),
    emails: state.emails,
    settings: state.settings,
    addCalendar: (account, calendar) => {
      const book = getBook(state, account);

      book.calendars.push(calendar);
      book.events.set(calendar.id, new Map());
    },
    seed: (account, event, calendarID = account) => {
      const { start, end, organizer, ...given } = event;

      getBook(state, account)
        .events.get(calendarID)
        ?.set(event.id, {
          status: 'confirmed',
          attendees: [],
          hiddenGuests: [],
          privateProperties: {},
          ...given,
          etag: state.makeEtag(),
          start: toStoredTime(start),
          end: toStoredTime(end),
          organizer: organizer === undefined ? calendarID : organizer,
        });
    },
    getEvent,
    change: (account, eventID, changes, calendarID) => {
      Object.assign(getEvent(account, eventID, calendarID), changes, { etag: state.makeEtag() });
    },
    listEvents: (account, calendarID = account) => [
      ...(getBook(state, account).events.get(calendarID)?.values() ?? []),
    ],
  };
}

function toStoredTime(text: string): StoredTime {
  return text.includes('T') ? { dateTime: text } : { date: text };
}
