import type { LoopRecord } from '../state/types.ts';
import { collectOpenTurn } from './pick-step.ts';

// The records since the thread last started afresh, the fresh start first, or all of them. A turn
// that was open then ends in its own transcript, so the new one starts after its end.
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

// Whether the thread started afresh while the turn was open, so what comes now is for the next
// transcript.
export function hasStartedFresh(turn: readonly LoopRecord[]): boolean {
  const openedAt = turn.findIndex((record) => record.kind === 'input');

  return turn
    .slice(openedAt + 1)
    .some((record) => record.kind === 'cleared' && record.reason === 'fresh');
}
