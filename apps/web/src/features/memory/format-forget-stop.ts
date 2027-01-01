import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { formatForgetCounts } from './format-forget-counts.ts';
import type { ForgetProgress } from './run-forget-all.ts';

// A missing answer or a stale selection can mean the item is already gone.
export function formatForgetStop(progress: ForgetProgress, errors: readonly unknown[]): string {
  const counts = errors.some((error) => error instanceof NoAnswerError || isStale(error))
    ? `At least ${formatForgetCounts(progress, 'upper')}`
    : formatForgetCounts(progress);

  return `The forget did not finish. ${counts}`;
}

// The inventory can grow between writes. The old count is no longer an upper bound.
export function formatInventoryStop(progress: ForgetProgress, error: unknown): string {
  if (isStale(error)) {
    const noun = progress.forgotten === 1 ? 'item' : 'items';

    return `Memory changed. ${String(progress.forgotten)} ${noun} forgotten. Count again to see how many remain.`;
  }

  return `${formatForgetStop(progress, [error])} ${describeRequestError(error)}`;
}

function isStale(error: unknown): boolean {
  return (
    error instanceof ActionFailureError &&
    error.result.kind === 'refused' &&
    pickField(error.result.refusal, 'kind') === 'stale-items'
  );
}
