import { field } from '@heynixie/kernel';
import type { ActionResult } from '@heynixie/kernel';
import { z } from 'zod';
import { messageType } from './message-type.ts';

const files = z.array(field.file());
const span = z.object({ start: z.int(), end: z.int(), source: z.enum(['pasted', 'dropped']) });

// Words and files, from the user, a feature or another thread. pasted marks the parts of the user's
// text that they pasted or dropped in, and so aren't their own words.
export const text = messageType({
  value: z.object({
    text: z.string(),
    files,
    pasted: z.array(span).exactOptional(),

    // The name of the device the user wrote from, as it was then.
    session: z.string().exactOptional(),

    // The zone their device was in, such as Asia/Tokyo, which the time they sent it shows in.
    zone: z.string().exactOptional(),
  }),
});

const actionResult = z.custom<ActionResult>(
  (value) => typeof value === 'object' && value !== null && 'kind' in value,
);

const key = z.string().nullable();
const pathPart = z.union([z.string(), z.number()]);
const edit = z.object({ path: z.array(pathPart), value: z.json() });
const note = z.string().exactOptional();
const later = z.object({ shortID: z.string(), untilMs: z.number(), isBack: z.boolean(), note });

// The result of an action that came after its step moved on. key is what the step acted under, or
// null for an action of a thread that has since ended. edits is what the user changed before approving,
// and later says that they put the question off.
export const lateResult = messageType({
  value: z.object({
    key,
    operation: z.string(),
    result: actionResult,
    edits: z.array(edit).exactOptional(),
    later: later.exactOptional(),
  }),
});

const run = z.object({ type: z.string(), id: z.string() });

// The thread's run was stopped, and its owner left the thread open to tidy up.
export const runStopped = messageType({ value: z.object({ run }) });

// The other thread ended, and never answered.
export const unanswered = messageType({ value: z.object({ asked: z.string() }) });

// Two threads woke each other too many times in a row, so the rest of theirs arrive without a wake.
export const exchangeLimit = messageType({
  value: z.object({ from: z.string(), to: z.string(), limit: z.int() }),
});

export const OWN_TYPES = { text, lateResult, runStopped, unanswered, exchangeLimit } as const;
