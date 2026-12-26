import { z } from 'zod';

const subjectRef = z.object({ type: z.string(), id: z.string() });
const useLimit = z.object({ type: z.string(), in: z.array(z.string()) });
const useLimits = z.array(useLimit);
const threadState = z.enum(['open', 'ended']);
const maxActions = z.record(z.string(), z.int().positive());

// Whose permissions a thread has in place of its own column's, copied as it opened: the kind whose
// column holds, the operations that the runs before it were narrowed to, or null for the whole
// column, and the limits of those runs, which its actions count toward.
const followed = z.object({
  kind: z.string(),
  operations: z.array(z.string()).nullable(),
  limits: z.array(z.object({ run: subjectRef, maxActions })),
});

const restoredThreads = z.array(
  z.object({
    threadID: z.string(),
    kind: z.string(),
    hasOpenRun: z.boolean(),
    hasOpenStep: z.boolean(),
    openActions: z.int().nonnegative(),
  }),
);

// What each event keeps in the clear: IDs, names of kinds, and counts, never anyone's words.
export const THREAD_SCHEMAS = {
  opened: z.object({
    feature: z.string(),
    kind: z.string(),
    cause: z.array(subjectRef),
    startedBy: z.string().nullable(),
    withheld: z.array(z.string()),
    inheritedUses: useLimits,

    // Left out by a thread that has its own column.
    followed: followed.optional(),
  }),
  runBegan: z.object({
    run: subjectRef,
    operations: z.array(z.string()).nullable(),
    onlyUses: useLimits,

    // Left out by a run with no limits.
    maxActions: maxActions.optional(),
  }),
  finished: z.object({ state: threadState }),
  said: z.object({ threadID: z.string(), sender: z.string() }),
  heard: z.object({ threadID: z.string(), sender: z.string() }),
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
    wakesInRow: z.int().nonnegative(),
    actionID: z.string().nullable(),
    isHeld: z.boolean(),
    isForUser: z.boolean(),

    // The ID of the thread it tells of, for a sender that named one.
    about: z.string().optional(),
  }),
  awaited: z.object({ actionIDs: z.array(z.string()) }),
  stepWoken: z.object({
    messageID: z.string(),
    type: z.string(),
    wakesInRow: z.int().nonnegative(),
  }),
  taken: z.object({ messageIDs: z.array(z.string()) }),

  // heardInterrupt: false leaves an interrupt that committed as the step ended for the next step.
  // isTurnOpen: the time belongs to a turn that isn't finished.
  stepEnded: z.object({
    nextAtMs: z.int().nullable(),
    heardInterrupt: z.boolean(),
    isTurnOpen: z.boolean(),
    isTurnFull: z.boolean().optional(),
  }),
  actionCounted: z.object({
    runs: z.array(subjectRef),
    operation: z.string(),
    keyDigest: z.string(),
  }),

  // isKept: false gives the places back.
  actionSettled: z.object({
    runs: z.array(subjectRef),
    operation: z.string(),
    keyDigest: z.string(),
    isKept: z.boolean(),
  }),
  restored: z.object({ copiedAtMs: z.int(), threads: restoredThreads }),
};

export type OpenedClear = z.infer<typeof THREAD_SCHEMAS.opened>;

export type SaidClear = z.infer<typeof THREAD_SCHEMAS.said>;

export type DeliveredClear = z.infer<typeof THREAD_SCHEMAS.delivered>;

export type TakenClear = z.infer<typeof THREAD_SCHEMAS.taken>;

export type StepEndedClear = z.infer<typeof THREAD_SCHEMAS.stepEnded>;

export const SUBJECT_LIST = z.array(subjectRef);
export const OPERATION_LIST = z.array(z.string());
export const USE_LIMIT_LIST = useLimits;
export const MAX_ACTIONS = maxActions;
export const FOLLOWED = followed;
export const RESTORED_THREADS = restoredThreads;

export type Followed = z.infer<typeof followed>;
