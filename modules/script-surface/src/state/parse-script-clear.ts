import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { SCRIPT_KINDS } from '../constants.ts';
import { storedFunctions } from './stored-functions.ts';
import { subjectList } from './subject-list.ts';

const storedStarted = z.object({
  actionID: z.string(),
  starterID: z.string(),
  startedAtMs: z.number(),
  cause: subjectList,
});

const storedFixed = z.object({
  zone: z.string(),
  functions: storedFunctions,
  seed: z.string(),
});

const storedHeard = z.object({
  place: z.int().positive(),
  operation: z.string(),
  count: z.int().positive(),
  kind: z.string(),
  actionID: z.string().nullable(),
  sources: subjectList,
  isPrivate: z.boolean(),
});

const storedReported = z.object({
  scriptID: z.string(),
  state: z.enum(['returned', 'threw', 'stopped']),
  isTold: z.boolean(),
});

export type ScriptClear =
  | { readonly kind: typeof SCRIPT_KINDS.started; readonly clear: z.infer<typeof storedStarted> }
  | { readonly kind: typeof SCRIPT_KINDS.fixed; readonly clear: z.infer<typeof storedFixed> }
  | { readonly kind: typeof SCRIPT_KINDS.heard; readonly clear: z.infer<typeof storedHeard> }
  | { readonly kind: typeof SCRIPT_KINDS.reported; readonly clear: z.infer<typeof storedReported> };

// The one reader of what each event of a script keeps in the clear. It throws UnreadableEventError for
// one that doesn't fit.
export function parseScriptClear(kind: string, clear: unknown): ScriptClear {
  return match(kind)
    .returnType<ScriptClear>()
    .with(SCRIPT_KINDS.started, (named) => ({
      kind: named,
      clear: parseStored(named, storedStarted, clear),
    }))
    .with(SCRIPT_KINDS.fixed, (named) => ({
      kind: named,
      clear: parseStored(named, storedFixed, clear),
    }))
    .with(SCRIPT_KINDS.heard, (named) => ({
      kind: named,
      clear: parseStored(named, storedHeard, clear),
    }))
    .with(SCRIPT_KINDS.reported, (named) => ({
      kind: named,
      clear: parseStored(named, storedReported, clear),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not a scripts event kind`);
    });
}
