import type { LoopRecord } from '../state/types.ts';
import { dropSummarized } from './drop-summarized.ts';
import { formatCause } from './format-cause.ts';

// What is said of a turn that gave up, from the records since the model's last message.
export function pickGaveUpText(sinceMessage: readonly LoopRecord[]): string {
  const sinceAnswer = dropSummarized(sinceMessage);
  const endedAt = sinceAnswer.findLastIndex((record) => record.kind === 'turn-ended');

  const startedAt =
    sinceAnswer.slice(0, endedAt).findLastIndex((record) => record.kind === 'turn-ended') + 1;

  const errors = sinceAnswer.slice(startedAt, endedAt + 1).flatMap((record) => {
    if (record.kind !== 'request-ended') {
      return [];
    }

    const cut = record.cutBy === 'restart' ? ['restart' as const] : [];

    return record.error === null ? cut : [record.error];
  });

  const lastError = errors.at(-1);

  return lastError === undefined
    ? "A thread's turn failed and stopped."
    : `A thread's turn failed and stopped, the last request ${formatCause(lastError)}.`;
}
