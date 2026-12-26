import { APIS_ORIGIN, GMAIL_ORIGIN } from '../constants.ts';
import type { Permission } from '../types.ts';
import type { GoogleRequest } from '../wire/call-google.ts';

// The cheapest read that each permission allows.
export const PROBE_REQUESTS: Readonly<Record<Permission, GoogleRequest>> = {
  gmail: { url: `${GMAIL_ORIGIN}/gmail/v1/users/me/labels` },
  calendar: {
    url: `${APIS_ORIGIN}/calendar/v3/calendars/primary/events`,
    query: { maxResults: '1' },
  },
  'calendar-list': {
    url: `${APIS_ORIGIN}/calendar/v3/users/me/calendarList`,
    query: { maxResults: '1' },
  },
  drive: { url: `${APIS_ORIGIN}/drive/v3/files`, query: { pageSize: '1', fields: 'files(id)' } },
};
