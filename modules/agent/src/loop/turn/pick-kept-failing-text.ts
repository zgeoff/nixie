import type { LoopRecord } from '../state/types.ts';
import { dropSummarized } from './drop-summarized.ts';
import { formatCause } from './format-cause.ts';
import { isFailedCompaction } from './is-failed-compaction.ts';

// Why an open turn keeps failing, or null while its failures are no news: fewer in a row than the
// limit, because the turn tries again. Neither a restart nor a failed summary counts as a try.
export function pickKeptFailingText(
  sinceMessage: readonly LoopRecord[],
  failureLimit: number,
): string | null {
  const sinceAnswer = dropSummarized(sinceMessage);
  const endedAt = sinceAnswer.findLastIndex((record) => record.kind === 'turn-ended');

  const failures = sinceAnswer
    .slice(endedAt + 1)
    .flatMap((record) =>
      record.kind === 'request-ended' && record.error !== null && !isFailedCompaction(record)
        ? [record.error]
        : [],
    );

  const lastFailure = failures.at(-1);

  return lastFailure === undefined || failures.length < failureLimit
    ? null
    : `A thread's model requests keep failing, the last ${formatCause(lastFailure)}.`;
}
