import { parseAddress } from '@heynixie/place-form';
import { PRIMARY } from './constants.ts';

// One name for the account's own calendar, which Google also gives under the account's address.
export function toCalendarID(calendarID: string, address: string): string {
  return parseAddress(calendarID) === address ? PRIMARY : calendarID;
}
