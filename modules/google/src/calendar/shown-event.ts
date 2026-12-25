import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { EVENT_SUBJECT_TYPE } from './constants.ts';

const answer = z.enum(['accepted', 'declined', 'needsAction', 'tentative']);
const shownGuest = z.object({ address: field.outsideText(), answer: answer.nullable() });

// An event as the assistant sees it, without nixie's ID of it.
export const shownEvent = z.object({
  title: field.outsideText(),
  start: z.string(),
  end: z.string(),
  isAllDay: z.boolean(),
  location: field.outsideText(),
  organizer: field.outsideText().nullable(),
  guests: z.array(shownGuest),
  hasMoreGuests: z.boolean(),
  yourAnswer: answer.nullable(),
  status: z.enum(['cancelled', 'confirmed', 'tentative']),
  link: field.outsideText().nullable(),
});

export type ShownEvent = z.infer<typeof shownEvent>;

export const eventID = field.id(EVENT_SUBJECT_TYPE);
