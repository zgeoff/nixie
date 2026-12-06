import { z } from 'zod';

export const datePattern = /^\d{4}-\d{2}-\d{2}$/u;

export const dateTimePattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/u;

// the calendar a tool reaches when the call names none
export const primaryCalendar = 'primary';
const responseValues = ['accepted', 'declined', 'tentative', 'needsAction'] as const;

// The fields of an event in a tool's output schema. The fields that cannot carry words are
// endorsed.
export const eventOutputShape = {
  event: z.string(),
  title: z.string(),
  start: z.string().nullable().meta({ 'x-endorsed': true }),
  end: z.string().nullable().meta({ 'x-endorsed': true }),
  isAllDay: z.boolean().meta({ 'x-endorsed': true }),
  location: z.string().nullable(),
  organizer: z.string().nullable(),
  guests: z.array(z.string()),
  yourResponse: z.enum(responseValues).nullable().meta({ 'x-endorsed': true }),
  status: z.enum(['confirmed', 'tentative', 'cancelled']).meta({ 'x-endorsed': true }),
};

// an email address as a guest: no space, comma, semicolon or angle bracket
export const guestAddressPattern = String.raw`^[^\s@,;<>]+@[^\s@,;<>]+$`;
