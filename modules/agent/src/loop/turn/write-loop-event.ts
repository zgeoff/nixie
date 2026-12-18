import type { EventParts } from './append-loop-event.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import type { StepRun } from './types.ts';

// Appends one record in a transaction of its own, so each commits before the next step reads.
export async function writeLoopEvent(
  run: StepRun,
  kind: `agent.${string}`,
  parts: EventParts,
): Promise<void> {
  await run.ctx.write((tx) => appendLoopEvent(tx, run.thread.threadID, kind, parts));
}
