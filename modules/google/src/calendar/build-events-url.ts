import { APIS_ORIGIN } from '../constants.ts';

// The address of a calendar's events, or of one of them.
export function buildEventsURL(calendarID: string, eventID?: string): string {
  const events = `${APIS_ORIGIN}/calendar/v3/calendars/${encodeURIComponent(calendarID)}/events`;

  return eventID === undefined ? events : `${events}/${encodeURIComponent(eventID)}`;
}
