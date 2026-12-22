import type { LoopRecord } from '../state/types.ts';

type OpenedRecord = Extract<LoopRecord, { kind: 'opened' }>;

// The opening of the transcript the next request sends, or undefined while it has none that still
// has its words. A summary or a rebuild starts another transcript.
export function findOpened(records: readonly LoopRecord[]): OpenedRecord | undefined {
  const last = records.findLast(
    (record) =>
      record.kind === 'opened' || record.kind === 'compacted' || record.kind === 'renewed',
  );

  return last?.kind === 'opened' && !last.erased ? last : undefined;
}
