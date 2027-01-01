import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';
import { CALL_ENDS, CALL_SUBJECT_TYPE } from '../constants.ts';
import { renderNews } from './render-news.ts';
import { renderReport } from './render-report.ts';

const actionLines = z.array(z.string());
const words = field.outsideText();

// What the inbox that rang hears of its ring. The kinds started and rang are written no more, and
// stay for records that already hold them.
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
  formatWords: renderNews,
});

// Nothing writes these any more. They stay so that reports already in a thread still open.
const report = threads.messages.type({
  pickShownAs: () => 'call',
  pickAbout: (value) => ({ type: CALL_SUBJECT_TYPE, id: value.callID }),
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
  formatWords: renderReport,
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

export const CALL_MESSAGE_TYPES = { news, report, brief, opening, closing } as const;
