import type { LoopRecord } from '../state/types.ts';

// The context of the transcript's newest answer that reported usage, or null when the transcript
// since it last opened, with a summary or a renewal, holds none.
export function findContextTokens(records: readonly LoopRecord[]): number | null {
  const opening = records.findLast(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  for (const record of records.toReversed()) {
    if (opening !== undefined && record.seq < opening.seq) {
      return null;
    }

    if (record.kind === 'message' && record.contextTokens !== null) {
      return record.contextTokens;
    }
  }

  return null;
}
