import { z } from 'zod';

const subjectRef = z.object({ type: z.string(), id: z.string() });
const useLimit = z.object({ type: z.string(), in: z.array(z.string()) });
const useLimits = z.array(useLimit);
const threadState = z.enum(['open', 'resting', 'ended']);

// What each event keeps in the clear: IDs, names of kinds, and counts, never anyone's words.
export const THREAD_SCHEMAS = {
  opened: z.object({
    feature: z.string(),
    kind: z.string(),
    cause: z.array(subjectRef),
    startedBy: z.string().nullable(),
    withheld: z.array(z.string()),
    inheritedUses: useLimits,
  }),
  runBegan: z.object({
    run: subjectRef,
    operations: z.array(z.string()).nullable(),
    onlyUses: useLimits,
  }),
  finished: z.object({ state: threadState }),
  said: z.object({ threadID: z.string(), sender: z.string() }),
  delivered: z.object({
    threadID: z.string(),
    type: z.string(),
    sender: z.string(),
    keyDigest: z.string(),
    from: z.object({
      kind: z.enum(['user', 'actor', 'thread', 'feature']),
      id: z.string(),
      actionID: z.string().nullable(),
    }),
    wakes: z.boolean(),
    wakesAtMs: z.int(),
    asks: z.boolean(),
    answers: z.string().nullable(),
    wakesInRow: z.int().nonnegative(),
    actionID: z.string().nullable(),
    isHeld: z.boolean(),
    isForUser: z.boolean(),
  }),
  awaited: z.object({ actionIDs: z.array(z.string()) }),
  stepWoken: z.object({
    messageID: z.string(),
    type: z.string(),
    wakesInRow: z.int().nonnegative(),
  }),
  taken: z.object({ messageIDs: z.array(z.string()) }),

  // heardInterrupt: false leaves an interrupt that committed as the step ended for the next step.
  stepEnded: z.object({ nextAtMs: z.int().nullable(), heardInterrupt: z.boolean() }),
};

export type OpenedClear = z.infer<typeof THREAD_SCHEMAS.opened>;

export type SaidClear = z.infer<typeof THREAD_SCHEMAS.said>;

export type DeliveredClear = z.infer<typeof THREAD_SCHEMAS.delivered>;

export type TakenClear = z.infer<typeof THREAD_SCHEMAS.taken>;

export type StepEndedClear = z.infer<typeof THREAD_SCHEMAS.stepEnded>;

export const SUBJECT_LIST = z.array(subjectRef);
export const OPERATION_LIST = z.array(z.string());
export const USE_LIMIT_LIST = useLimits;
