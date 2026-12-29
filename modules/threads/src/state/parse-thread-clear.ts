import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { THREAD_KINDS } from '../constants.ts';
import { THREAD_SCHEMAS } from './thread-schemas.ts';

type Schemas = typeof THREAD_SCHEMAS;

// What an event of a kind keeps in the clear. An interrupt and a drop keep nothing there.
export type ThreadClear =
  | {
      readonly [Name in keyof Schemas]: {
        readonly kind: (typeof THREAD_KINDS)[Name];
        readonly clear: z.infer<Schemas[Name]>;
      };
    }[keyof Schemas]
  | { readonly kind: typeof THREAD_KINDS.interrupted | typeof THREAD_KINDS.dropped };

// The one reader of what the events of a thread and its messages keep in the clear, in every shape a
// kept store holds. A missing list of what a thread may do is refused, because reading it as empty
// could let the thread do more.
export function parseThreadClear(kind: string, clear: unknown): ThreadClear {
  return match(kind)
    .returnType<ThreadClear>()
    .with(THREAD_KINDS.imported, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.imported, clear),
    }))
    .with(THREAD_KINDS.opened, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.opened, clear),
    }))
    .with(THREAD_KINDS.runBegan, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.runBegan, clear),
    }))
    .with(THREAD_KINDS.finished, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.finished, clear),
    }))
    .with(THREAD_KINDS.delivered, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.delivered, clear),
    }))
    .with(THREAD_KINDS.said, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.said, clear),
    }))
    .with(THREAD_KINDS.awaited, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.awaited, clear),
    }))
    .with(THREAD_KINDS.stepWoken, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.stepWoken, clear),
    }))
    .with(THREAD_KINDS.taken, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.taken, clear),
    }))
    .with(THREAD_KINDS.stepEnded, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.stepEnded, clear),
    }))
    .with(THREAD_KINDS.heard, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.heard, clear),
    }))
    .with(THREAD_KINDS.actionCounted, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.actionCounted, clear),
    }))
    .with(THREAD_KINDS.actionSettled, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.actionSettled, clear),
    }))
    .with(THREAD_KINDS.restored, (named) => ({
      kind: named,
      clear: parseStored(named, THREAD_SCHEMAS.restored, clear),
    }))
    .with(THREAD_KINDS.interrupted, THREAD_KINDS.dropped, (named) => ({ kind: named }))
    .otherwise(() => {
      throw new Error(`${kind} is not a threads event kind`);
    });
}
