import type { LoopRecord } from '../state/types.ts';

// The messages of a turn that no context on the transcript was read for: all of them as the turn
// opens and after its transcript was rebuilt, and those that joined since the last read. A wake is
// no message, so the model gets nothing it didn't ask for.
export function collectUnmatchedInputs(turn: readonly LoopRecord[]): readonly LoopRecord[] {
  const rebuiltIndex = turn.findLastIndex((record) => record.kind === 'renewed');

  const readIndex = turn.findLastIndex(
    (record, index) =>
      record.kind === 'context' && record.afterRequestID === undefined && index > rebuiltIndex,
  );

  return turn.slice(readIndex + 1).filter((record) => record.kind === 'input' && !record.wake);
}
