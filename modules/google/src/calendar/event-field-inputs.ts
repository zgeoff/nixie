import { z } from 'zod';
import { eventTime } from './event-time.ts';

const MOST_GUESTS = 100;
const MOST_ADDRESS_CHARS = 254;
const guestList = z.array(z.string().max(MOST_ADDRESS_CHARS)).max(MOST_GUESTS);

// The fields that a new event and a change of one share.
export const EVENT_FIELD_INPUTS = {
  title: z.string().trim().min(1).max(1000),
  start: eventTime.describe(
    'When it starts, as RFC 3339 with an offset, such as 2027-03-14T09:30:00+13:00, or as a date alone for an all-day event, such as 2027-03-14.',
  ),
  end: eventTime.describe(
    'When it ends, in the same form as start. For an all-day event, give the day after its last day, so 2027-03-15 ends an event on 2027-03-14.',
  ),
  location: z.string().max(1000),
  description: z.string().max(20_000),
  guests: guestList,
};
