import { StepFailedError } from '@heynixie/tasks/runner';
import { buildFailedTurnSpent } from './build-failed-turn-spent';
import type { LoopStep } from './types';

export interface StepErrorMarks {
  readonly isWaitingForOwner: boolean;
  readonly isFinal?: true;
  readonly causeText?: string;
}

// Every step error of the loop step carries the tally of the turn's spend so far.
export function buildLoopStepError(
  loop: LoopStep,
  reason: string,
  marks: StepErrorMarks,
): StepFailedError {
  return new StepFailedError(`the loop step failed: ${reason}`, {
    reason,
    ...marks,
    records: [buildFailedTurnSpent(loop)],
  });
}
