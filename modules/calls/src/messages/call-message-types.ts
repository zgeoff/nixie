import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { CALL_ENDS } from '../constants.ts';
import { renderNews } from './render-news.ts';
import { renderReport } from './render-report.ts';

const actionLines = z.array(z.string());
const words = field.outsideText();

const news = threads.messages.type({
  pickShownAs: () => 'call',
  value: z.object({
    what: z.enum(['started', 'rang', 'answered', 'unreached', 'ended']),
    callID: field.id('calls.call'),
    threadID: field.id('threads.thread'),

    // What the assistant's texts call the user, as it opens a sentence.
    ownerName: z.string(),
    endedBy: z.enum(CALL_ENDS).nullable(),
    minutes: z.int(),

    // A summary follows.
    hasSummary: z.boolean(),

    // Why another thread rang.
    reason: field.modelText().nullable(),
  }),
  formatWords: (shown) =>
    renderNews({ ...shown, callID: String(shown.callID), threadID: String(shown.threadID) }),
});

const report = threads.messages.type({
  pickShownAs: () => 'call',
  value: z.object({
    callID: field.id('calls.call'),
    threadID: field.id('threads.thread'),
    minutes: z.int(),

    // A model wrote it from what was said, which anyone near the microphone or any tool may have said.
    summary: words.nullable(),

    // What the call's actions came to, such as "Sent 1: mail.send", when there is no summary.
    actions: actionLines,

    // What came for the call too late for it to hear, such as the answer to a card.
    unheard: z.array(words).exactOptional(),
  }),
  formatWords: (shown) =>
    renderReport({ ...shown, callID: String(shown.callID), threadID: String(shown.threadID) }),
});

const brief = threads.messages.type({
  value: z.object({ text: field.modelText() }),
  formatWords: (shown) => `From the conversation, for this call:\n${shown.text}`,
});

const none = z.object({});

// The call begins, so its step looks for the browser.
const opening = threads.messages.type({ isForThread: true, value: none });

// The call is over, so its step writes the report.
const closing = threads.messages.type({ isForThread: true, value: none });

export const CALL_MESSAGE_TYPES = { news, report, brief, opening, closing } as const;
