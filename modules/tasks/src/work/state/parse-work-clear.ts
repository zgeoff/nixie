import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { TASK_KINDS } from '../constants.ts';
import { WORK_SCHEMAS } from './work-schemas.ts';

type Schemas = typeof WORK_SCHEMAS;

// What an event of a kind keeps in the clear. A task that ends itself, a wake and a rest keep nothing there.
export type WorkClear =
  | {
      readonly [Name in keyof Schemas]: {
        readonly kind: (typeof TASK_KINDS)[Name];
        readonly clear: z.infer<Schemas[Name]>;
      };
    }[keyof Schemas]
  | { readonly kind: (typeof TASK_KINDS)['ending' | 'woken'] };

// The one reader of what the events of a task and its runs keep in the clear. A missing list of actions or a missing limit is refused, because reading either as none
// could let the task use or spend more.
export function parseWorkClear(kind: string, clear: unknown): WorkClear {
  return match(kind)
    .returnType<WorkClear>()
    .with(TASK_KINDS.created, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.created, clear),
    }))
    .with(TASK_KINDS.changed, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.changed, clear),
    }))
    .with(TASK_KINDS.undone, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.undone, clear),
    }))
    .with(TASK_KINDS.runOpened, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.runOpened, clear),
    }))
    .with(TASK_KINDS.replied, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.replied, clear),
    }))
    .with(TASK_KINDS.runEnded, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.runEnded, clear),
    }))
    .with(TASK_KINDS.ended, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.ended, clear),
    }))
    .with(TASK_KINDS.skipped, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.skipped, clear),
    }))
    .with(TASK_KINDS.waitBroken, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.waitBroken, clear),
    }))
    .with(TASK_KINDS.waitSet, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.waitSet, clear),
    }))
    .with(TASK_KINDS.metered, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.metered, clear),
    }))
    .with(TASK_KINDS.reported, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.reported, clear),
    }))
    .with(TASK_KINDS.limitReached, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.limitReached, clear),
    }))
    .with(TASK_KINDS.limitsRaised, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.limitsRaised, clear),
    }))
    .with(TASK_KINDS.toolGone, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.toolGone, clear),
    }))
    .with(TASK_KINDS.transcriptErased, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.transcriptErased, clear),
    }))
    .with(TASK_KINDS.asked, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.asked, clear),
    }))
    .with(TASK_KINDS.askClosed, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.askClosed, clear),
    }))
    .with(TASK_KINDS.messageKept, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.messageKept, clear),
    }))
    .with(TASK_KINDS.messageUnwoken, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.messageUnwoken, clear),
    }))
    .with(TASK_KINDS.modelTaken, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.modelTaken, clear),
    }))
    .with(TASK_KINDS.cardSet, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.cardSet, clear),
    }))
    .with(TASK_KINDS.runRenewed, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.runRenewed, clear),
    }))
    .with(TASK_KINDS.changeWaits, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.changeWaits, clear),
    }))
    .with(TASK_KINDS.changeDropped, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.changeDropped, clear),
    }))
    .with(TASK_KINDS.starterFreed, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.starterFreed, clear),
    }))
    .with(TASK_KINDS.ending, TASK_KINDS.woken, (named) => ({ kind: named }))
    .otherwise(() => {
      throw new Error(`${kind} is not a tasks event kind`);
    });
}
