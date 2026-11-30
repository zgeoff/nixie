import type { TasksContext } from '@heynixie/tasks/task';
import { runSeededAnswer } from './run-seeded-answer';

// The owner declines the action proposal with this short ID.
export function seedDeclinedProposal(context: TasksContext, shortID: string): Promise<void> {
  return runSeededAnswer(context, shortID, 'decline');
}
