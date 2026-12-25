import type { TaskAskRow } from '../../types.ts';
import type { TaskItem } from '../types.ts';

// Whether whoever asked a task hears how it ends anyway, as the task that started it does when a report
// wakes it. The news of the end is then the answer.
export function isToldByReport(
  asked: Pick<TaskItem, 'started_by' | 'definition'>,
  ask: Pick<TaskAskRow, 'task_id'>,
): boolean {
  return asked.started_by === ask.task_id && asked.definition.report === 'wake';
}
