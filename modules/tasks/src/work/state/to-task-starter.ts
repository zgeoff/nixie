import type { TaskItem, TaskStarter } from '../types.ts';

// What asked for a task. A task from before nixie kept the thread came from the user, the conversation
// or a task, whose reports all go to the conversation, so it counts as the conversation's.
export function toTaskStarter(
  task: Pick<TaskItem, 'started_by' | 'started_in'>,
  conversationID: string,
): TaskStarter {
  return { taskID: task.started_by, threadID: task.started_in ?? conversationID };
}
