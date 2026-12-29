import type { LoopRecord } from '../state/types.ts';

export function hasUnsentLiveResult(
  records: readonly LoopRecord[],
  hasLiveToolResult: (name: string) => boolean,
): boolean {
  const answerIndex = records.findLastIndex((record) => record.kind === 'message');
  const answer = records[answerIndex];

  if (answer?.kind !== 'message') {
    return false;
  }

  const later = records.slice(answerIndex + 1);

  return (
    !later.some((record) => record.kind === 'request-started') &&
    answer.toolUses.some(
      (use) =>
        hasLiveToolResult(use.name) &&
        later.some(
          (record) =>
            record.kind === 'tool-use-ended' &&
            record.toolUseID === use.id &&
            record.outcome === 'done',
        ),
    )
  );
}
