import { PRIMARY } from './constants.ts';

// A calendar as a card names it: the account's own one by the account's address, as Google does.
export function formatCalendar(calendarID: string, address: string): string {
  return calendarID === PRIMARY ? address : calendarID;
}
