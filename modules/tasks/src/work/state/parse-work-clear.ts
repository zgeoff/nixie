import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { TASK_KINDS } from '../constants.ts';
import { WORK_SCHEMAS } from './work-schemas.ts';

type Schemas = typeof WORK_SCHEMAS;

// What an event of a kind keeps in the clear. A task that ends itself, a wait set again and a wake
// keep nothing there.
export type WorkClear =
  | {
      readonly [Name in keyof Schemas]: {
        readonly kind: (typeof TASK_KINDS)[Name];
        readonly clear: z.infer<Schemas[Name]>;
      };
    }[keyof Schemas]
  | {
      readonly kind: typeof TASK_KINDS.ending | typeof TASK_KINDS.waitSet | typeof TASK_KINDS.woken;
    };

// The one reader of what the events of a task and its runs keep in the clear, in every shape a kept
// store holds. A missing list of actions or a missing limit is refused, because reading either as none
// could let the task use or spend more.
export function parseWorkClear(kind: string, clear: unknown): WorkClear {
  return match(kind)
    .returnType<WorkClear>()
    .with(TASK_KINDS.created, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.created, clear),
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
    .with(TASK_KINDS.metered, (named) => ({
      kind: named,
      clear: parseStored(named, WORK_SCHEMAS.metered, clear),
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
    .with(TASK_KINDS.ending, TASK_KINDS.waitSet, TASK_KINDS.woken, (named) => ({ kind: named }))
    .otherwise(() => {
      throw new Error(`${kind} is not a tasks event kind`);
    });
}
