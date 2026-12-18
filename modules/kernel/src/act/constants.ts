import { z } from 'zod';

const subjectRef = z.object({ type: z.string(), id: z.string() });
const useLimit = z.object({ type: z.string(), in: z.array(z.string()) });
const useLimits = z.array(useLimit);

export const ACTION_STARTED = 'kernel.action-started';
export const ACTION_RULED = 'kernel.action-ruled';
export const ACTION_SETTLED = 'kernel.action-settled';
export const ACTION_EDITED = 'kernel.action-edited';
export const ACTION_DESCRIBED = 'kernel.action-described';
export const CAUSE_STOPPED = 'kernel.cause-stopped';

// Clear fields hold only IDs, names, digests, states and times: never the user's words.
export const ACTION_STARTED_CLEAR = z.object({
  operation: z.string(),
  actorID: z.string(),
  cause: z.array(subjectRef),
  onlyUses: useLimits.optional(),
  inputDigest: z.string(),
  askedAtMs: z.int(),
  journal: z.object({ toolUseID: z.string(), operation: z.string(), count: z.int() }).nullable(),
  routine: z.literal(true).optional(),
});

export const ACTION_RULED_CLEAR = z.object({
  position: z.int(),
  check: z.enum(['new', 'answer', 'attempt']),
  phase: z.enum(['before-prepare', 'commit']),
  ruling: z.enum(['allow', 'ask', 'deny']),
  routine: z.literal(true).optional(),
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
  routine: z.literal(true).optional(),
});

export const ACTION_DESCRIBED_CLEAR = z.object({
  // The operation may keep its result from everyone but the actor who asked, so its account is too.
  isPrivate: z.literal(true).optional(),
});

export const CAUSE_STOPPED_CLEAR = z.object({
  cause: subjectRef,
  stoppedAtMs: z.int(),
});
