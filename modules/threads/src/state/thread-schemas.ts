import { z } from 'zod';

const subjectRef = z.object({ type: z.string(), id: z.string() });
const threadState = z.enum(['open', 'resting', 'ended']);

// What each event keeps in the clear: IDs, names of kinds, and counts, never anyone's words.
export const THREAD_SCHEMAS = {
  opened: z.object({
    feature: z.string(),
    kind: z.string(),
    cause: z.array(subjectRef),
    startedBy: z.string().nullable(),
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
    actionID: z.string().nullable(),
    isHeld: z.boolean(),
    isForUser: z.boolean(),
  }),
  awaited: z.object({ actionIDs: z.array(z.string()) }),
  taken: z.object({ messageIDs: z.array(z.string()) }),
  stepEnded: z.object({ nextAtMs: z.int().nullable() }),
};

export const SUBJECT_LIST = z.array(subjectRef);
