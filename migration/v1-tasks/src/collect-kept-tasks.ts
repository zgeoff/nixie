import type { V1StartedTaskRow, V1TaskSource } from './types';

// The tasks that the conversation or another task started and that you keep open. Each one rests, with its
// last run over or idle and nothing that it waits for but a message.
export function collectKeptTasks(source: V1TaskSource): readonly V1StartedTaskRow[] {
  const busyIDs = new Set([
    ...source.runs
      .filter((run) => run.ended_sequence === null && run.isIdle !== true)
      .map((run) => run.task_id),
    ...source.waits.filter((wait) => wait.wait_state === 'open').map((wait) => wait.task_id),
    ...source.timers
      .filter((timer) => timer.fired_sequence === null && timer.withdrawn_sequence === null)
      .map((timer) => timer.task_id),
    ...source.codingTasks.map((task) => task.task_id),
  ]);

  const restingIDs = new Set(
    source.tasks
      .filter((task) => task.state === 'waiting' && !busyIDs.has(task.task_id))
      .map((task) => task.task_id),
  );

  return source.startedTasks.filter((task) => !task.is_disposable && restingIDs.has(task.task_id));
}
