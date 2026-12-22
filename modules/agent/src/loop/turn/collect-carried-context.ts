import type { LoopRecord } from '../state/types.ts';

type ContextRecord = Extract<LoopRecord, { kind: 'context' }>;

// The context records the model's next request carries, as the request builder lays it out: after
// a renewal, only what came after; after a summary, the compacting turn's context, which stays word
// for word, and what came after. An erased record is never sent.
export function collectCarriedContext(records: readonly LoopRecord[]): ContextRecord[] {
  const openingIndex = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[openingIndex];
  const after = records.slice(openingIndex + 1);
  const turnID = opening?.kind === 'compacted' ? opening.turnID : null;

  const kept =
    turnID === null
      ? []
      : records
          .slice(0, openingIndex)
          .filter((record) => record.kind === 'context' && record.turnID === turnID);

  return [...kept, ...after].filter(
    (record): record is ContextRecord => record.kind === 'context' && !record.erased,
  );
}
