import type { ActionResult } from '@heynixie/kernel';
import { z } from 'zod';
import { messageType } from './message-type.ts';

const files = z.array(z.string());

// Words and files, from the user, a feature or another thread.
export const text = messageType({ value: z.object({ text: z.string(), files }) });

const actionResult = z.custom<ActionResult>(
  (value) => typeof value === 'object' && value !== null && 'kind' in value,
);

const key = z.string().nullable();

// The result of an action that came after its step moved on. key is what the step acted under, or
// null for an action of a thread that has since ended.
export const lateResult = messageType({
  value: z.object({ key, operation: z.string(), result: actionResult }),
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
