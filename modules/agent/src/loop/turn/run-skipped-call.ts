import type { CallRef } from '../state/types.ts';
import type { TurnStop } from './pick-step.ts';
import type { Moved, StepRun } from './types.ts';
import { writeCallText } from './write-keyed-end.ts';

const SKIPPED_CALL_TEXTS: Readonly<Record<TurnStop, string>> = {
  interrupt: 'This call did not run: the owner interrupted the turn.',
  limit: 'This call did not run: the turn reached its limit.',
};

export function runSkippedCall(
  run: StepRun,
  turnID: string,
  call: CallRef,
  reason: TurnStop,
): Promise<Moved> {
  return writeCallText(run, turnID, call, {
    outcome: 'interrupted',
    text: SKIPPED_CALL_TEXTS[reason],
  });
}
