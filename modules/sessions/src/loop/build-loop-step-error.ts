import { StepFailedError } from '@heynixie/tasks/runner';
import { buildFailedTurnSpent } from './build-failed-turn-spent';
import type { LoopStep } from './types';

export interface StepErrorMarks {
  readonly isWaitingForOwner: boolean;
  readonly isFinal?: true;

  // the host's own text, which the step error's payload holds
  readonly causeText?: string;

  // the sequences of the records the step refused, which the step error's payload holds
  readonly refused?: readonly number[];

  // text a guest wrote, which goes in the message that the step error keeps under its key
  readonly detail?: string;
}

// Every step error of the loop step carries the tally of the turn's spend so far.
export function buildLoopStepError(
  loop: LoopStep,
  reason: string,
  marks: StepErrorMarks,
): StepFailedError {
  const { detail, ...failure } = marks;
  const failed = `the loop step failed: ${reason}`;
  const message = detail === undefined ? failed : `${failed}: ${detail}`;

  return new StepFailedError(message, {
    reason,
    ...failure,
    records: [buildFailedTurnSpent(loop)],
  });
}
