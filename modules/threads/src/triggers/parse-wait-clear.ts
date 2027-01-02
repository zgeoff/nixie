import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { WAIT_KINDS } from '../constants.ts';
import { USE_LIMIT_LIST } from '../state/thread-schemas.ts';

const subjectRef = z.object({ type: z.string(), id: z.string() });
const names = z.array(z.string());
const ceiling = z.object({ kind: z.string(), withheld: names });

// What each event keeps in the clear: names, IDs, times and digests, never what a wait asks for.
const WAIT_SCHEMAS = {
  set: z
    .object({
      owner: z.enum(['asker', 'thread']),
      feature: z.string(),
      key: z.string(),
      threadID: z.string().nullable(),
      on: z.string(),
      kind: z.string(),
      operations: names.nullable(),
      ceiling: ceiling.nullable(),
      onlyUses: USE_LIMIT_LIST,
      cause: z.array(subjectRef),
      sinceMs: z.int(),
      untilMs: z.int().nullable(),
      windowMs: z.int().nonnegative(),

      // Left out by a trigger of a thread on its own, and by each set before triggers had them.
      targetID: z.string().exactOptional(),
      agentID: z.string().nullable().exactOptional(),
      setBy: z.string().exactOptional(),
    })
    .refine((clear) => clear.threadID !== null || clear.targetID !== undefined, {
      path: ['threadID'],
      error: 'name the inbox or shared thread that can hear this trigger',
    }),

  // A firing can have no eligible inbox. A hearer can wake, decline or accept without waking.
  heard: z.object({
    keyDigest: z.string(),
    threadID: z.string().nullable(),
    wakeAtMs: z.int().nullable(),
    refused: z.enum(['ended', 'unknown', 'no-file', 'too-many-files']).nullable(),
  }),
  rebound: z.object({ cause: z.array(subjectRef) }),
  gone: z.object({ goneSinceMs: z.int().nullable() }),
  untilSet: z.object({ untilMs: z.int() }),

  // reason is null when what broke the wait works again.
  broken: z.object({ reason: z.enum(['match', 'source-gone', 'refused', 'missed']).nullable() }),
};

type Schemas = typeof WAIT_SCHEMAS;

export type WaitClear =
  | {
      readonly [Name in keyof Schemas]: {
        readonly kind: (typeof WAIT_KINDS)[Name];
        readonly clear: z.infer<Schemas[Name]>;
      };
    }[keyof Schemas]
  | { readonly kind: typeof WAIT_KINDS.ended };

// The one reader of what each event of a wait keeps in the clear, which throws UnreadableEventError
// for a shape that doesn't fit. A missing ceiling, list of operations or list of limits is refused,
// because reading it as none could let the wait hear more.
export function parseWaitClear(kind: string, clear: unknown): WaitClear {
  return match(kind)
    .returnType<WaitClear>()
    .with(WAIT_KINDS.set, (named) => ({
      kind: named,
      clear: parseStored(named, WAIT_SCHEMAS.set, clear),
    }))
    .with(WAIT_KINDS.rebound, (named) => ({
      kind: named,
      clear: parseStored(named, WAIT_SCHEMAS.rebound, clear),
    }))
    .with(WAIT_KINDS.heard, (named) => ({
      kind: named,
      clear: parseStored(named, WAIT_SCHEMAS.heard, clear),
    }))
    .with(WAIT_KINDS.gone, (named) => ({
      kind: named,
      clear: parseStored(named, WAIT_SCHEMAS.gone, clear),
    }))
    .with(WAIT_KINDS.untilSet, (named) => ({
      kind: named,
      clear: parseStored(named, WAIT_SCHEMAS.untilSet, clear),
    }))
    .with(WAIT_KINDS.broken, (named) => ({
      kind: named,
      clear: parseStored(named, WAIT_SCHEMAS.broken, clear),
    }))
    .with(WAIT_KINDS.ended, (named) => ({ kind: named }))
    .otherwise(() => {
      throw new Error(`${kind} is not a wait's event kind`);
    });
}
