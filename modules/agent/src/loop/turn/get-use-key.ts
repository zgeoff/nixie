import type { LoopRecord } from '../state/types.ts';
import { getUseAnswer } from './get-use-answer.ts';

// The request whose answer made the tool use, and the tool use's ID: a provider may number its tool
// uses afresh in each answer, so the ID alone can name two uses of one turn.
export function getUseKey(records: readonly LoopRecord[], toolUseID: string): string {
  return `${getUseAnswer(records, toolUseID).requestID}/${toolUseID}`;
}
