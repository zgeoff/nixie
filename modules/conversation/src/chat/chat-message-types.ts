import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';

const pastedSpan = z.object({
  start: z.int().nonnegative(),
  end: z.int().nonnegative(),
  source: z.enum(['pasted', 'dropped']),
});

const pastedSpans = z.array(pastedSpan);
const fileIDs = z.array(field.file());

// What the user wrote, with the device they wrote it on and when.
const posted = threads.messages.type({
  hasWords: true,
  pickShownAs: () => 'owner',
  value: z.object({
    text: field.ownerText(),
    pasted: pastedSpans.exactOptional(),
    fileIDs: fileIDs.exactOptional(),
    session: z.string().exactOptional(),
    zone: z.string().exactOptional(),
    writtenAtMs: z.number().exactOptional(),
  }),
});

// Why a turn came to nothing, in nixie's own words. Only the user reads it, so the assistant never
// takes it for something it said.
const failed = threads.messages.type({
  isForUser: true,
  value: z.object({ text: z.string(), turnID: z.string() }),
});

// The user forgot a message. ownerName is their name at the start of a sentence.
const forgotten = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: z.object({ messageID: field.id('threads.message'), ownerName: z.string() }),
  formatWords: (shown) => `${shown.ownerName} forgot message ${String(shown.messageID)}`,
});

// The user pressed Retry after a turn came to nothing. ownerName is their name at the start of a
// sentence.
const retried = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'retry',
  value: z.object({ ownerName: z.string() }),
  formatWords: (shown) => `${shown.ownerName} asked you to try again`,
});

// Where the user started the conversation fresh. Only the user sees it, as a line across the page.
const startedFresh = threads.messages.type({
  isForUser: true,
  value: z.object({}),
});

const wentQuiet = threads.messages.type({
  value: z.object({
    // When the user last wrote, left out when they never did.
    lastMessageAtMs: field.time().exactOptional(),
  }),
  formatWords: (shown) =>
    shown.lastMessageAtMs === undefined
      ? 'The conversation is quiet.'
      : `The conversation has been quiet since ${String(shown.lastMessageAtMs)}.`,
});

// The conversation's own messages, by the name each is delivered under.
export const CHAT_MESSAGE_TYPES = {
  posted,
  failed,
  forgotten,
  retried,
  startedFresh,
  wentQuiet,
} as const;
