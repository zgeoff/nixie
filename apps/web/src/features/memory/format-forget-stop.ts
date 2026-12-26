import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { formatForgetCounts } from './format-forget-counts.ts';
import type { ForgetProgress } from './run-forget-all.ts';

// A missing answer or a stale selection can mean the item is already gone.
export function formatForgetStop(progress: ForgetProgress, errors: readonly unknown[]): string {
  const counts = errors.some(
    (error) =>
      error instanceof NoAnswerError ||
      (error instanceof ActionFailureError &&
        error.result.kind === 'refused' &&
        pickField(error.result.refusal, 'kind') === 'stale-items'),
  )
    ? `At least ${formatForgetCounts(progress).replace(', ', ', at most ')}`
    : formatForgetCounts(progress);

  return `The forget did not finish. ${counts}`;
}
