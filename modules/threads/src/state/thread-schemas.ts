import { z } from 'zod';

const subjectRef = z.object({ type: z.string(), id: z.string() });
const useLimit = z.object({ type: z.string(), in: z.array(z.string()) });
const threadState = z.enum(['open', 'ended']);

// Whose column a thread has in place of its own, copied as it opened.
const followed = z.object({ kind: z.string() });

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
  assigned: z.object({
    actorID: z.string(),
    subject: subjectRef.nullable(),
    membership: subjectRef.nullable(),
    caller: z.string().nullable(),
    requesterID: z.string().nullable(),
    audience: z.array(z.string()).nullable(),
  }),
  opened: z.object({
    feature: z.string(),
    kind: z.string(),
    cause: z.array(subjectRef),
    startedBy: z.string().nullable(),

    // Left out by a thread that has its own column.
    followed: followed.optional(),
  }),
  runBegan: z.object({ run: subjectRef }),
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
    wakeLimitReached: z.literal(true).optional(),
    wakeChain: z.enum(['peer', 'reset']).optional(),
    wakesAtMs: z.int(),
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
  taken: z.object({
    messageIDs: z.array(z.string()),
    skipped: z.array(z.string()).optional(),
  }),

  // heardInterrupt: false leaves an interrupt that committed as the step ended for the next step.
  // isTurnOpen: the time belongs to a turn that isn't finished.
  stepEnded: z.object({
    nextAtMs: z.int().nullable(),
    heardInterrupt: z.boolean(),
    isTurnOpen: z.boolean(),
    isTurnFull: z.boolean().optional(),
  }),
  restored: z.object({ copiedAtMs: z.int(), threads: restoredThreads }),
};

export type DeliveredClear = z.infer<typeof THREAD_SCHEMAS.delivered>;

export const SUBJECT_LIST = z.array(subjectRef);
export const USE_LIMIT_LIST = z.array(useLimit);
export const FOLLOWED = followed;
export const RESTORED_THREADS = restoredThreads;
