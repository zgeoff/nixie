import type { PartReport } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { FailureKind } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';

// Whether the thread's turns get their answers, from its records since the model last answered. One
// failure is no news, because the turn tries again. A refused credential is, because only the user can
// put it right.
export function pickTurnsReport(sinceAnswer: readonly LoopRecord[]): PartReport {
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
    return { isReady: true };
  }

  const lastError = errors.at(-1);

  return {
    isReady: false,
    reason:
      lastError === undefined
        ? 'A turn of the conversation failed.'
        : `${formatCount(errors.length)}, ${formatCause(lastError)}.`,
  };
}

function formatCount(count: number): string {
  return count === 1
    ? "The conversation's last model request failed"
    : `The conversation's last ${String(count)} model requests failed`;
}

function formatCause(cause: FailureKind | 'restart'): string {
  return match(cause)
    .with('auth', () => 'the last because the provider refused the credential')
    .with('restart', () => 'the last because nixie restarted')
    .otherwise((kind) => `the last with ${kind}`);
}
