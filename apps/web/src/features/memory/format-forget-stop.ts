import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { formatForgetCounts } from './format-forget-counts.ts';
import type { ForgetProgress } from './run-forget-all.ts';

// How far a forget of several items got before these errors. An item that got no answer may be gone
// too, so the counts are then bounds.
export function formatForgetStop(progress: ForgetProgress, errors: readonly unknown[]): string {
  const counts = errors.some((error) => error instanceof NoAnswerError)
    ? `At least ${formatForgetCounts(progress).replace(', ', ', at most ')}`
    : formatForgetCounts(progress);

  return `The forget did not finish. ${counts}`;
}
