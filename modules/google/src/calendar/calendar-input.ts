import { z } from 'zod';

export const eventInput = z
  .string()
  .describe(
    'The ID of the event, as calendar.list_events shows it, such as ' +
      'g4h7k2m9qa.7kq2r9s1t0v3. Pass it whole, with any part after an @.',
  );

export const calendarInput = z
  .string()
  .describe(
    'The ID of the calendar, as calendar.list_calendars shows it, such as ' +
      'family0123@group.calendar.google.com. Leave it out for the primary calendar.',
  );

const dateTimeNote =
  'Write a time in RFC 3339 with an offset, such as 2026-11-18T09:30:00+11:00, or a date, ' +
  'such as 2026-11-18, for an all-day event.';

export const startNote = `When the event starts. ${dateTimeNote}`;

export const endNote =
  `When the event ends. ${dateTimeNote} An all-day event ends on the day after its last ` +
  'day, so a one-day event on 2026-11-18 ends on 2026-11-19.';
