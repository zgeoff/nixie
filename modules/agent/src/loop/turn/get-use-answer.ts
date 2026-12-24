import invariant from 'tiny-invariant';
import type { LoopRecord } from '../state/types.ts';

type AnswerRecord = Extract<LoopRecord, { readonly kind: 'message' }>;

// The record of the answer that asked for the tool use, the newest one with its ID.
export function getUseAnswer(records: readonly LoopRecord[], toolUseID: string): AnswerRecord {
  const answer = records.findLast(
    (record) =>
      record.kind === 'message' && record.toolUses.some((candidate) => candidate.id === toolUseID),
  );

  invariant(answer?.kind === 'message', 'a use runs only for a tool use of an answer');

  return answer;
}
