import type { TasksContext } from '@heynixie/tasks/task';
import { runSeededAnswer } from './run-seeded-answer';

// The owner approves the action proposal with this short ID, which queues its action.
export function seedApprovedProposal(context: TasksContext, shortID: string): Promise<void> {
  return runSeededAnswer(context, shortID, 'approve');
}
