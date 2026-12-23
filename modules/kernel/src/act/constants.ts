import { z } from 'zod';
import { systemActor } from '../authoring/system-actor.ts';

const subjectRef = z.object({ type: z.string(), id: z.string() });
const useLimit = z.object({ type: z.string(), in: z.array(z.string()) });

export const ACTION_STARTED = 'kernel.action-started';
export const ACTION_RULED = 'kernel.action-ruled';
export const ACTION_SETTLED = 'kernel.action-settled';
export const ACTION_EDITED = 'kernel.action-edited';
export const ACTION_DESCRIBED = 'kernel.action-described';
export const CAUSE_STOPPED = 'kernel.cause-stopped';

// The loop that erases old results, and the actor it erases them as, so a read can tell a result
// that expired from one a forget erased.
export const RESULT_EXPIRY_LOOP = 'kernel.result-expiry';
export const RESULT_EXPIRY_ACTOR = systemActor(RESULT_EXPIRY_LOOP);

// Clear fields hold only IDs, names, digests, states and times: never the user's words.
export const ACTION_STARTED_CLEAR = z.object({
  operation: z.string(),
  actorID: z.string(),
  cause: z.array(subjectRef),

  // The action keeps its work's limits, so an approval given later is judged under them again.
  onlyUses: z.array(useLimit).optional(),
  inputDigest: z.string(),
  askedAtMs: z.int(),

  // The caller's key, under which the action acts at most once.
  once: z.string().optional(),
  routine: z.literal(true).optional(),
});

export const CREDITS = z.array(z.object({ item: subjectRef, version: z.number() }));

export const ACTION_RULED_CLEAR = z.object({
  position: z.int(),
  check: z.enum(['new', 'answer', 'attempt']),
  phase: z.enum(['before-prepare', 'commit']),
  ruling: z.enum(['allow', 'ask', 'deny']),
  routine: z.literal(true).optional(),

  // The items that decided the ruling. An older ruling kept them in its payload alone, and counts for
  // none of them.
  credits: CREDITS.optional(),
});

export const ACTION_SETTLED_CLEAR = z.object({
  state: z.enum([
    'asked',
    'done',
    'refused',
    'denied',
    'rejected',
    'withdrawn',
    'expired',
    'sending',
    'sent',
    'revoked',
    'failed',
  ]),
  reads: z.array(subjectRef),
  sources: z.array(subjectRef).optional(),

  // The short ID of the question whose rejection settled this action too.
  earlierShortID: z.string().optional(),
  routine: z.literal(true).optional(),

  // The action was refused in a way that better evidence may lift, so its key acts anew.
  freesKey: z.literal(true).optional(),

  // The kept result holds digests in place of secret fields, so nobody may read it as the result.
  isDigested: z.literal(true).optional(),

  // What the work that asked could ask for, on an action that a card or a send leaves unfinished. An
  // older one kept none, and reads as holding nothing.
  reach: z.array(z.string()).optional(),
});

// The operation may keep its result from everyone but the actor who asked, so its summary too.
export const ACTION_DESCRIBED_CLEAR = z.object({ isPrivate: z.boolean().optional() });

export const CAUSE_STOPPED_CLEAR = z.object({
  cause: subjectRef,
  stoppedAtMs: z.int(),
});

// What the assistant reads of an action that a stop cut off while its prepare ran, in v1's words.
export const CUT_OFF_REASON =
  'This call was interrupted, and nixie does not know whether it ran. Check before you call.';

// What the assistant reads of an action that a forget came during, in v1's words for a code run.
export const FORGOTTEN_REASON = 'A forget came during this action, so nixie kept nothing from it.';

// What the record of an action reads when its caller gave up on it while it ran.
export const CALLED_OFF_REASON =
  'this was called off while it ran, so part of it may have happened';

// The repeat of a key asked inside the action it repeats, which would wait on itself for good.
export const SELF_WAIT_REASON =
  'this action repeats a key that is still running in the same call, and an action cannot wait on itself';
