import type { CalendarBook, CalendarState, StoredEvent } from './types.ts';

// The calendars of an account, which has one of its own from the start.
export function getBook(state: Pick<CalendarState, 'books'>, account: string): CalendarBook {
  const known = state.books.get(account);

  if (known !== undefined) {
    return known;
  }

  const book: CalendarBook = {
    calendars: [
      {
        id: account,
        summary: account,
        accessRole: 'owner',
        timeZone: 'Pacific/Auckland',
        primary: true,
      },
    ],
    events: new Map([[account, new Map<string, StoredEvent>()]]),
  };

  state.books.set(account, book);

  return book;
}
