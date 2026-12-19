import type { LoopRecord } from '../state/types.ts';
import { collectOpenTurn } from './pick-step.ts';

// The records since the thread last started afresh, the fresh start first. A turn that was still open
// then ends in its own transcript, so the new one waits for that.
export function pickCurrentTranscript(records: readonly LoopRecord[]): readonly LoopRecord[] {
  const index = records.findLastIndex(
    (record) => record.kind === 'cleared' && record.reason === 'fresh',
  );

  const start = records[index];

  if (start === undefined) {
    return records;
  }

  const after = records.slice(index + 1);

  if (collectOpenTurn(records.slice(0, index)) === null) {
    return [start, ...after];
  }

  const endIndex = after.findIndex((record) => record.kind === 'turn-ended');

  return endIndex === -1 ? records : [start, ...after.slice(endIndex + 1)];
}
