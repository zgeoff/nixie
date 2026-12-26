import { z } from 'zod';
import { eventTime } from './event-time.ts';

const MOST_GUESTS = 100;
const MOST_ADDRESS_CHARS = 254;
const guestList = z.array(z.string().max(MOST_ADDRESS_CHARS)).max(MOST_GUESTS);

// The fields that a new event and a change of one share.
export const EVENT_FIELD_INPUTS = {
  title: z.string().min(1).max(1000),
  start: eventTime,
  end: eventTime,
  location: z.string().max(1000),
  description: z.string().max(20_000),
  guests: guestList,
};
