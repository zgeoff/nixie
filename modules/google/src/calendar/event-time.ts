import { z } from 'zod';

const EVENT_TIME = z.union([z.iso.datetime({ offset: true }), z.iso.date()]);

// A time with its offset, or a date for a whole day.
export const eventTime = z.string().refine((text) => EVENT_TIME.safeParse(text).success, {
  error: 'use RFC 3339 with an offset, such as 2027-03-14T09:30:00+13:00, or a date alone',
});
