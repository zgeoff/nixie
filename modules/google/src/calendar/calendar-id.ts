import { z } from 'zod';

// Google's own ID of a calendar, which has the form of an address, or primary. It goes into the path of
// a request, so it holds nothing that a path or nixie's own marks use.
export const calendarID = z
  .string()
  .regex(
    /^(?:primary|[^\s@/<>"&]+@[^\s@/<>"&]+)$/u,
    'pass a calendarID from calendar_list_calendars, or primary',
  );
