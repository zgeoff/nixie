import { field } from '@heynixie/kernel';
import type { ActionResult } from '@heynixie/kernel';
import { z } from 'zod';
import { WAIT_SUBJECT_TYPE } from '../constants.ts';
import type { PastedSpan } from '../types.ts';
import { createMessageType } from './create-message-type.ts';

const span: z.ZodType<PastedSpan> = z.object({
  start: z.int().nonnegative(),
  end: z.int().nonnegative(),
  source: z.enum(['pasted', 'dropped']),
});

const storedFiles = z.array(field.file());

// Words from the user, a feature or another thread.
export const text = createMessageType({
  value: z.object({
    text: z.string(),
    pasted: z.array(span).exactOptional(),
    fileIDs: storedFiles.exactOptional(),
    session: z.string().exactOptional(),
    zone: z.string().exactOptional(),
  }),
});

const actionResult = z.custom<ActionResult>(
  (value) => typeof value === 'object' && value !== null && 'kind' in value,
);

// The question about the action that closed last, and when the user approved the action.
const question = z.object({ shortID: z.string(), approvedAtMs: z.number().exactOptional() });

const later = z.object({
  shortID: z.string(),
  untilMs: z.number(),
  isBack: z.boolean(),
  note: z.string().exactOptional(),
});

// The result of an action that came after its step moved on. key is what the step acted under, or
// null for an action of a thread that has since ended. later says that the user put the question
// off.
export const lateResult = createMessageType({
  value: z.object({
    key: z.string().nullable(),
    operation: z.string(),
    result: actionResult,
    question: question.exactOptional(),
    later: later.exactOptional(),
  }),
});

const subjectRef = z.object({ type: z.string(), id: z.string() });

// The thread's run was stopped, and the thread was left open to tidy up. Only an older store holds one.
export const runStopped = createMessageType({ value: z.object({ run: subjectRef }) });

// A message from one thread to another went past the wake limit, so it came without a wake. times
// is the limit. Only an older store holds one.
export const wakeLimitReached = createMessageType({
  value: z.object({ from: z.string(), to: z.string(), times: z.int() }),
});

// A wait of the thread can no longer fire, and why. It stays, and goes on by itself when what broke it
// is mended.
export const waitBroken = createMessageType({
  value: z.object({
    waitID: field.id(WAIT_SUBJECT_TYPE),
    on: z.string(),
    reason: z.enum(['match', 'source-gone', 'refused', 'missed']),
  }),
});

export const OWN_TYPES = {
  text,
  lateResult,
  runStopped,
  wakeLimitReached,
  'wait-broken': waitBroken,
} as const;
