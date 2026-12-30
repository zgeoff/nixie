import type { PartReport } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { FailureKind } from '../../types.ts';
import { toSentenceStart } from '../../words/render/to-sentence-start.ts';
import type { LoopRecord } from '../state/types.ts';
import { isFailedCompaction } from './is-failed-compaction.ts';

// Whether the thread's turns get their answers, from its records since the model's last message. A few
// failures are no news, because the turn tries again, and as many in a row as the limit are. A refused
// credential is news at once, because only the user can put it right. A summary is an answer too.
export function pickTurnsReport(
  sinceMessage: readonly LoopRecord[],
  failureLimit: number,
  threadName: string,
): PartReport {
  const summarizedAt = sinceMessage.findLastIndex((record) => record.kind === 'compacted');
  const sinceAnswer = sinceMessage.slice(summarizedAt + 1);

  const errors = sinceAnswer.flatMap((record) => {
    if (record.kind !== 'request-ended') {
      return [];
    }

    const cut = record.cutBy === 'restart' ? ['restart' as const] : [];

    return record.error === null ? cut : [record.error];
  });

  const hasGivenUp = sinceAnswer.some(
    (record) => record.kind === 'turn-ended' && record.outcome === 'failed',
  );

  if (!hasGivenUp && !errors.includes('auth')) {
    return pickTryingReport(sinceAnswer, failureLimit, threadName);
  }

  const lastError = errors.at(-1);

  return {
    isReady: false,
    reason:
      lastError === undefined
        ? `A turn of ${threadName} failed.`
        : `${formatCount(errors.length, threadName)}, ${formatCause(lastError)}.`,
  };
}

// The report of a turn that still tries again. The turn goes on after a restart or without a summary,
// so neither counts as a failed try.
function pickTryingReport(
  sinceAnswer: readonly LoopRecord[],
  failureLimit: number,
  threadName: string,
): PartReport {
  const failures = sinceAnswer.flatMap((record) =>
    record.kind === 'request-ended' && record.error !== null && !isFailedCompaction(record)
      ? [record.error]
      : [],
  );

  const lastFailure = failures.at(-1);

  return lastFailure === undefined || failures.length < failureLimit
    ? { isReady: true }
    : {
        isReady: false,
        reason: `${formatCount(failures.length, threadName)}, ${formatCause(lastFailure)}.`,
      };
}

function formatCount(count: number, threadName: string): string {
  const owner = `${toSentenceStart(threadName)}'s`;

  return count === 1
    ? `${owner} last model request failed`
    : `${owner} last ${String(count)} model requests failed`;
}

function formatCause(cause: FailureKind | 'restart'): string {
  return match(cause)
    .with('auth', () => 'the last because the provider refused the credential')
    .with('restart', () => 'the last because nixie restarted')
    .otherwise((kind) => `the last with ${kind}`);
}
