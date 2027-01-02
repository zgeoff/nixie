import type { LoopRecord } from './types.ts';

export type WakeRecord = Extract<LoopRecord, { readonly kind: 'wake' }>;

// The wakes since the inbox last opened a turn. A read that opens a turn with messages leaves them
// behind, so a wake beside a message is dropped.
export function collectPendingWakes(records: readonly LoopRecord[]): WakeRecord[] {
  const read = records.findLast((record) => record.kind === 'input');

  return records.filter(
    (record): record is WakeRecord =>
      record.kind === 'wake' && (read === undefined || record.seq > read.seq),
  );
}
