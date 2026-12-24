import { parseStored } from '@heynixie/events';
import { z } from 'zod';
import {
  ACTION_DESCRIBED,
  ACTION_EDITED,
  ACTION_RULED,
  ACTION_SETTLED,
  ACTION_STARTED,
  CAUSE_STOPPED,
} from './constants.ts';
import { STORED_CREDITS } from './stored-credits.ts';

const subjectRef = z.object({ type: z.string(), id: z.string() });
const useLimit = z.object({ type: z.string(), in: z.array(z.string()) });

// Clear fields hold only IDs, names, digests, states and times: never the user's words.
const startedClear = z.object({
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

const ruledClear = z.object({
  position: z.int(),
  check: z.enum(['new', 'answer', 'attempt']),
  phase: z.enum(['before-prepare', 'commit']),
  ruling: z.enum(['allow', 'ask', 'deny']),
  routine: z.literal(true).optional(),

  // The items that decided the ruling, left out when none did.
  credits: STORED_CREDITS.optional(),
});

const settledClear = z.object({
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

  // What the action wrote, left out when it wrote nothing.
  writes: z.array(subjectRef).optional(),

  // The short ID of the question whose rejection settled this action too.
  earlierShortID: z.string().optional(),
  routine: z.literal(true).optional(),

  // The action was refused in a way that better evidence may lift, so its key acts anew.
  freesKey: z.literal(true).optional(),

  // The kept result holds a mark in place of each secret field, so nobody may read it as the result.
  omitsSecret: z.literal(true).optional(),

  // What the work that asked could ask for, on an action that a card or a send leaves unfinished.
  reach: z.array(z.string()).optional(),
});

// The operation may keep its result from everyone but the actor who asked, so its summary too.
const describedClear = z.object({
  isPrivate: z.boolean().optional(),
  hasPrivateLine: z.literal(true).optional(),

  // The action ran, and its impact said that it changes data.
  changesData: z.literal(true).optional(),

  // What the action used or wrote, for one with private words.
  touched: z.array(subjectRef).optional(),
});

const editedClear = z.object({ hasPrivateLine: z.literal(true).optional() });

const stoppedClear = z.object({
  cause: subjectRef,
  stoppedAtMs: z.int(),
});

const clears = {
  [ACTION_STARTED]: startedClear,
  [ACTION_RULED]: ruledClear,
  [ACTION_SETTLED]: settledClear,
  [ACTION_DESCRIBED]: describedClear,
  [ACTION_EDITED]: editedClear,
  [CAUSE_STOPPED]: stoppedClear,
};

export type ActionClears = {
  readonly [Kind in keyof typeof clears]: z.output<(typeof clears)[Kind]>;
};

const readers: { readonly [Kind in keyof ActionClears]: z.ZodType<ActionClears[Kind]> } = clears;

// The one reader of the clear fields of each action event, and of a stopped cause.
export function parseActionClear<Kind extends keyof ActionClears>(
  kind: Kind,
  clear: unknown,
): ActionClears[Kind] {
  return parseStored(kind, readers[kind], clear);
}
