import { z } from 'zod';

const dateTime = z.iso.datetime({ offset: true });
const date = z.iso.date();
const time = z.union([z.object({ dateTime }), z.object({ date })]);
const optionalText = z.string().optional();
const optionalNumber = z.number().optional();
const email = z.string().regex(/^[^@\s]+@[^@\s]+$/u);

const attendee = z.object({
  email,
  responseStatus: optionalText,
  comment: optionalText,
  additionalGuests: optionalNumber,
});

const propertyValue = z.string().nullable();
const properties = z.record(z.string(), propertyValue);
const extendedProperties = z.object({ private: properties });

// What an insert or a patch of an event takes.
export const eventBody = z.object({
  id: optionalText,
  summary: optionalText,
  location: optionalText,
  description: optionalText,
  start: time.optional(),
  end: time.optional(),
  attendees: z.array(attendee).optional(),
  attendeesOmitted: z.boolean().optional(),
  extendedProperties: extendedProperties.optional(),
});
