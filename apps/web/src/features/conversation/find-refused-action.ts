import type { TranscriptRecord } from './types.ts';

// The action of the last call that ended since the newest fresh start, when it was refused.
export function findRefusedAction(all: readonly TranscriptRecord[]): string | null {
  const last = all.findLast(
    (record) =>
      record.kind === 'tool-use-ended' ||
      (record.kind === 'cleared' && record.detail['reason'] === 'fresh'),
  );

  const actionID = last?.detail['actionID'];

  return last?.kind === 'tool-use-ended' &&
    last.detail['outcome'] === 'refused' &&
    typeof actionID === 'string'
    ? actionID
    : null;
}
