import type { LoopRecord } from '../state/types.ts';

// A quiet wake's turn keeps its records, and the model never sees them again. A summary made in
// that turn stays, since it covers the conversation before the wake.
export function dropOmittedTurns(records: readonly LoopRecord[]): readonly LoopRecord[] {
  const omitted = new Set(
    records.flatMap((record) =>
      record.kind === 'turn-ended' && record.omitted ? [record.turnID] : [],
    ),
  );

  return omitted.size === 0
    ? records
    : records.filter(
        (record) =>
          record.kind === 'compacted' ||
          !('turnID' in record && record.turnID !== null && omitted.has(record.turnID)),
      );
}
