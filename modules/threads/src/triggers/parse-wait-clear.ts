import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { WAIT_KINDS } from '../constants.ts';

const subjectRef = z.object({ type: z.string(), id: z.string() });
const names = z.array(z.string());
const ceiling = z.object({ kind: z.string(), withheld: names });

// What each event keeps in the clear: names, IDs, times and digests, never what a wait asks for.
const WAIT_SCHEMAS = {
  set: z.object({
    feature: z.string(),
    key: z.string(),
    on: z.string(),
    kind: z.string(),
    operations: names.nullable(),
    ceiling: ceiling.nullable(),
    cause: z.array(subjectRef),
    sinceMs: z.int(),
    untilMs: z.int().nullable(),
    windowMs: z.int().nonnegative(),
  }),

  // threadID is null when the waiter named none. wakeAtMs is set when the thread took the message,
  // and refused when it would not.
  heard: z.object({
    keyDigest: z.string(),
    threadID: z.string().nullable(),
    wakeAtMs: z.int().nullable(),
    refused: z.enum(['ended', 'unknown', 'no-file', 'too-many-files']).nullable(),
  }),
  gone: z.object({ goneSinceMs: z.int().nullable() }),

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

// The one reader of what each event of a wait keeps in the clear. It takes every shape a kept store
// holds and gives today's, and throws UnreadableEventError for one that doesn't fit. A missing
// ceiling or list of operations is refused, because reading it as none could let the wait hear more.
export function parseWaitClear(kind: string, clear: unknown): WaitClear {
  return match(kind)
    .returnType<WaitClear>()
    .with(WAIT_KINDS.set, (named) => ({
      kind: named,
      clear: parseStored(named, WAIT_SCHEMAS.set, clear),
    }))
    .with(WAIT_KINDS.heard, (named) => ({
      kind: named,
      clear: parseStored(named, WAIT_SCHEMAS.heard, clear),
    }))
    .with(WAIT_KINDS.gone, (named) => ({
      kind: named,
      clear: parseStored(named, WAIT_SCHEMAS.gone, clear),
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
