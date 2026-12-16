import type { Ref } from '@heynixie/core';
import type { LoopRecord } from '../state/types.ts';

// The sources of the context blocks the model's next request carries: those of the turn that
// compacted, which stay word for word, and of every turn after it, unless erased.
export function collectGivenSources(records: readonly LoopRecord[]): readonly Ref[] {
  const compactedIndex = records.findLastIndex((record) => record.kind === 'compacted');
  const compacted = records[compactedIndex];
  const compactingTurnID = compacted?.kind === 'compacted' ? compacted.turnID : null;

  return records.flatMap((record, index) =>
    record.kind === 'context' &&
    !record.erased &&
    (index > compactedIndex || (compactingTurnID !== null && record.turnID === compactingTurnID))
      ? record.sources
      : [],
  );
}
