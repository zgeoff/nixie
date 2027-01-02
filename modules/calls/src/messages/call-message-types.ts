import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { CALL_ENDS } from '../constants.ts';
import { renderNews } from './render-news.ts';

// What the inbox that rang hears of its ring.
const news = threads.messages.type({
  pickShownAs: () => 'call',
  value: z.object({
    what: z.enum(['answered', 'unreached', 'ended']),
    callID: field.id('calls.call'),

    // What the assistant's texts call the user, as it opens a sentence.
    ownerName: z.string(),
    endedBy: z.enum(CALL_ENDS).nullable(),
  }),
  formatWords: renderNews,
});

const brief = threads.messages.type({
  value: z.object({ text: field.modelText() }),
  formatWords: (shown) => `Passed to this call:\n${shown.text}`,
});

const none = z.object({});

// The call begins, so its step looks for the browser.
const opening = threads.messages.type({ isForThread: true, value: none });

// The call is over, so its step writes the report.
const closing = threads.messages.type({ isForThread: true, value: none });

export const CALL_MESSAGE_TYPES = { news, brief, opening, closing } as const;
