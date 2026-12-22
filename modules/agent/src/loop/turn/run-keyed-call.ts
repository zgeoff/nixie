import type { ToolUse } from '../../types.ts';
import type { CallRef } from '../state/types.ts';
import { getUseKey } from './get-use-key.ts';
import { runSkippedCall } from './run-skipped-call.ts';
import { runUntilInterrupted } from './run-until-interrupted.ts';
import type { Moved, StepRun } from './types.ts';
import { writeKeyedEnd } from './write-keyed-end.ts';

export interface KeyedCall {
  readonly turnID: string;
  readonly call: CallRef;
  readonly use: ToolUse;
}

// Runs a call's use under its key and keeps what it came to. An interrupt ends the call at once, so
// an action that is stuck never holds the turn open.
export async function runKeyedCall(run: StepRun, keyed: KeyedCall): Promise<Moved> {
  const step = run.thread.step;
  const turnID = keyed.turnID;
  const call = keyed.call;
  const key = getUseKey(run.records, call.id);

  const startSeq = await run.ctx.read((tx) => tx.readHeadSeq());

  const ended = await runUntilInterrupted(run, turnID, async (interrupted) => ({
    used: await step.runKeyed(key, keyed.use, interrupted),
  }));

  // The interrupt was recorded first, so the next step ends the call with the turn.
  if (ended === null) {
    return 'continue';
  }

  return ended.used === null
    ? runSkippedCall(run, turnID, call, 'interrupt')
    : writeKeyedEnd(run, { turnID, call, used: ended.used, startSeq });
}
