import { UNKNOWN_RESULT_TEXT } from '../constants.ts';
import { buildToolUse } from './build-tool-use.ts';
import { getUseKey } from './get-use-key.ts';
import type { Step } from './pick-step.ts';
import { readCallInput } from './read-call-input.ts';
import { runKeyedCall } from './run-keyed-call.ts';
import { runSkippedCall } from './run-skipped-call.ts';
import type { Moved, StepRun } from './types.ts';
import { writeCallText, writeKeyedEnd } from './write-call-end.ts';

type CutCall = Extract<Step, { readonly kind: 'end-call' }>;

// Ends a use that a crash left with a start and no result. On a step of the threads service it is
// asked for again under its key, which acts once, or only looked up when the turn is over. Any other
// thread can't tell what became of it.
export async function runCutCall(run: StepRun, cut: CutCall): Promise<Moved> {
  const turnID = cut.turnID;
  const call = cut.call;
  const step = run.thread.step;

  const input = await run.ctx.read((tx) => readCallInput(tx, run.records, call.id));

  if (step === undefined || input === null) {
    return writeCallText(run, turnID, call, { outcome: 'unknown', text: UNKNOWN_RESULT_TEXT });
  }

  const use = buildToolUse(run, call, input);

  if (cut.stop === undefined) {
    return runKeyedCall(run, step, { turnID, call, use });
  }

  const found = await step.readKeyed(getUseKey(run.records, call.id), use);

  return found === null
    ? runSkippedCall(run, turnID, call, cut.stop)
    : writeKeyedEnd(run, turnID, call, found);
}
