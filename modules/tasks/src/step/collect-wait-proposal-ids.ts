import type { StepResult } from '../types';
import { conversationTaskID } from '../utils/conversation-task-id';

// The proposals that a step result lists as waits, each once. The conversation reads a settlement in
// the note of its next turn, so it waits on none.
export function collectWaitProposalIDs(
  taskID: string,
  result: Pick<StepResult, 'waits'>,
): readonly string[] {
  if (taskID === conversationTaskID) {
    return [];
  }

  return [...new Set((result.waits ?? []).map((wait) => wait.proposalID))];
}
