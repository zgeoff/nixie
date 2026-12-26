import type { ToolUse } from '../../types.ts';
import type { ToolUseRef } from '../state/types.ts';
import { getUseAnswer } from './get-use-answer.ts';
import { runSkippedToolUse } from './run-skipped-tool-use.ts';
import { runUntilInterrupted } from './run-until-interrupted.ts';
import type { Moved, StepRun } from './types.ts';
import { writeKeyedEnd } from './write-keyed-end.ts';

export interface KeyedUseInput {
  readonly turnID: string;
  readonly ref: ToolUseRef;
  readonly use: ToolUse;
}

// Runs a tool use under its key and keeps what it came to. An interrupt ends the tool use at once,
// so an action that is stuck never holds the turn open.
export async function runKeyedToolUse(run: StepRun, keyed: KeyedUseInput): Promise<Moved> {
  const step = run.thread.step;
  const turnID = keyed.turnID;
  const ref = keyed.ref;
  const askedSeq = getUseAnswer(run.records, ref.id).seq;

  const startSeq = await run.ctx.read((tx) => tx.readHeadSeq());

  const ended = await runUntilInterrupted(run, turnID, async (interrupted) => ({
    used: await step.runKeyed(keyed.use, askedSeq, interrupted),
  }));

  // The interrupt was recorded first, so the next step ends the tool use with the turn.
  if (ended === null) {
    return 'continue';
  }

  return ended.used === null
    ? runSkippedToolUse(run, turnID, ref, 'interrupt')
    : writeKeyedEnd(run, { turnID, ref, used: ended.used, startSeq });
}
