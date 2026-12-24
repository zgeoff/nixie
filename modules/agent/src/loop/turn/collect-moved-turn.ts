import type { LoopRecord } from '../state/types.ts';
import type { OpenTurn } from './pick-step.ts';

// What the model that a turn moves to reads of the turn, beside its messages. Its context is read again.
const MOVED_KINDS: ReadonlySet<LoopRecord['kind']> = new Set([
  'input',
  'news',
  'message',
  'tool-use-input',
  'tool-use-ended',
  'task-state',
]);

// The open turn as its transcript held it, for another model to go on with: its messages, answers, calls
// and results. Calls that an earlier rebuild of the turn took out stay out. A record that has lost its
// words since that rebuild stays in, so the next request sees the loss and rebuilds without the calls.
export function collectMovedTurn(turn: OpenTurn | null): LoopRecord[] {
  if (turn === null) {
    return [];
  }

  const cutIndex = turn.records.findLastIndex(
    (record) =>
      record.kind === 'compacted' || (record.kind === 'renewed' && record.reason !== 'model'),
  );

  return turn.records.filter((record, index) => {
    if (!('turnID' in record) || record.turnID !== turn.turnID) {
      return false;
    }

    return index > cutIndex
      ? MOVED_KINDS.has(record.kind)
      : (record.kind === 'input' || record.kind === 'news') && !record.erased;
  });
}
