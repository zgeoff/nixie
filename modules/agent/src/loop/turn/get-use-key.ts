import invariant from 'tiny-invariant';
import type { LoopRecord } from '../state/types.ts';

// The request whose answer made the call, and the call: a provider may number its calls afresh in
// each answer, so its ID alone can name two uses of one turn.
export function getUseKey(records: readonly LoopRecord[], callID: string): string {
  const answer = records.findLast(
    (record) =>
      record.kind === 'message' && record.calls.some((candidate) => candidate.id === callID),
  );

  invariant(answer?.kind === 'message', 'a use runs only for a call of an answer');

  return `${answer.requestID}/${callID}`;
}
