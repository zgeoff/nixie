import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';

// Another task kept a moment.
const kept = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: z.object({
    momentID: field.id('moments.moment'),
    title: field.modelText(),
    taskName: field.modelText(),
    keptThisWeek: z.int(),
  }),
  formatWords: (shown) =>
    `Another of your tasks (${shown.taskName}) kept a moment: ${shown.title}. Moment ${String(shown.momentID)}. Moments kept this week: ${String(shown.keptThisWeek)}.`,
});

// The user forgot a moment. ownerName is their name at the start of a sentence.
const forgotten = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: z.object({ momentID: field.id('moments.moment'), ownerName: z.string() }),
  formatWords: (shown) => `${shown.ownerName} forgot moment ${String(shown.momentID)}`,
});

// What the conversation is told, by the name each is delivered under.
export const MOMENT_MESSAGE_TYPES = { kept, forgotten } as const;
