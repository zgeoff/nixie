import { appendLoopEvent } from './append-loop-event.ts';
import type { EventParts } from './append-loop-event.ts';
import type { StepRun } from './types.ts';

// Appends one record in a transaction of its own, so each commits before the next step reads.
export function writeLoopEvent(run: StepRun, kind: string, parts: EventParts): void {
  run.ctx.transaction((tx) => {
    appendLoopEvent(tx, run.thread.threadID, kind, parts);
  });
}
