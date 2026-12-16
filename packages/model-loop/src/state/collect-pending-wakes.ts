import type { LoopRecord } from './types.ts';

export type WakeRecord = Extract<LoopRecord, { readonly kind: 'wake' }>;

// The wakes since the inbox last opened a turn or moved its cursor. A read that opens a turn with
// messages or the owner's decisions leaves them behind, so a wake beside either is dropped.
export function collectPendingWakes(records: readonly LoopRecord[]): WakeRecord[] {
  const read = records.findLast(
    (record) => record.kind === 'input' || record.kind === 'cursor' || record.kind === 'settled',
  );

  return records.filter(
    (record): record is WakeRecord =>
      record.kind === 'wake' && (read === undefined || record.seq > read.seq),
  );
}
