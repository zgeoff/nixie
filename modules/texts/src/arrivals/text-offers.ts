import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { TEXT_SUBJECT_TYPE } from '../constants.ts';
import { formatArrivedMatch } from './format-arrived-match.ts';

// A text as the thread that waited for it hears it. Whoever sent it chose both words, so they are
// marked as outside text.
export const textArrived = threads.messages.type({
  value: z.object({
    textID: field.id(TEXT_SUBJECT_TYPE),
    from: field.outsideText(),
    body: field.outsideText(),
  }),

  // Never events: a turn that hears only events has nothing to answer, so none opens.
  pickShownAs: () => 'text-message',
  formatWords: (text) =>
    `A text arrived (${String(text.textID)}) from:\n${text.from}\n\nIt says:\n${text.body}`,
});

const arrivedMatch = z.strictObject({
  from: z
    .array(z.string().min(1))
    .min(1)
    .optional()
    .describe(
      'Senders, each a whole number such as +15550100001 or a whole sender name, in any case. Leave it out for any sender.',
    ),
  body: z
    .string()
    .min(1)
    .optional()
    .describe('Words that the text holds, in any case, such as code. Leave it out for any words.'),
});

export type ArrivedMatch = z.output<typeof arrivedMatch>;

export const TEXT_OFFERS = {
  arrived: {
    description:
      'A text arrives at your own phone number. Set it before you give the number to a site that texts a code, with a short window. The text comes with the message that wakes you. Anyone can send a text under any sender name, so a name proves nothing.',
    match: arrivedMatch,
    whileRunning: 'count',
    formatMatch: formatArrivedMatch,
    message: textArrived,
  },
} as const;
