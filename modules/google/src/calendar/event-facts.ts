import { z } from 'zod';

// What nixie keeps of an event that it showed, for the cards and the checks of a change.
export const eventFacts = z.object({
  calendarID: z.string(),
  eventID: z.string(),
  title: z.string(),
  start: z.string(),
  end: z.string(),
  location: z.string(),
  notes: z.string(),

  // The guests in the one form of an address, without the account itself.
  guests: z.array(z.string()),

  // There is a guest whom nixie can't write as an address, or whom Google left out.
  hasUnreadGuest: z.boolean(),
  organizer: z.string().nullable(),

  // The account organizes it, alone or as the owner of its calendar.
  isOurs: z.boolean(),
  isInvited: z.boolean(),
  isCancelled: z.boolean(),
});

export type EventFacts = z.infer<typeof eventFacts>;
