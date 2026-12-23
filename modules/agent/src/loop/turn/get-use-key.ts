import invariant from 'tiny-invariant';
import type { LoopRecord } from '../state/types.ts';

// The request whose answer made the tool use, and the tool use's ID: a provider may number its tool
// uses afresh in each answer, so the ID alone can name two uses of one turn.
export function getUseKey(records: readonly LoopRecord[], toolUseID: string): string {
  const answer = records.findLast(
    (record) =>
      record.kind === 'message' && record.toolUses.some((candidate) => candidate.id === toolUseID),
  );

  invariant(answer?.kind === 'message', 'a use runs only for a tool use of an answer');

  return `${answer.requestID}/${toolUseID}`;
}
