import { toTaskThreadID } from './to-task-thread-id.ts';

interface TaskThreadIDs {
  readonly task_id: string;
  readonly thread_id: string | null;
}

// The thread that a message about the task names: the run's, or the task's own when no run is told of.
export function pickToldThreadID(
  task: TaskThreadIDs,
  run: { readonly thread_id: string } | null,
): string {
  return run?.thread_id ?? task.thread_id ?? toTaskThreadID(task.task_id, null);
}
