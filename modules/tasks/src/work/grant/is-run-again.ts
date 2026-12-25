import type { TaskItem } from '../types.ts';

// Whether a task works while the user may be away: at a time or on a trigger, or each time that a
// message comes. One that starts as it is made asks while the user is there.
export function isRunAgain(task: Pick<TaskItem, 'definition' | 'is_ongoing'>): boolean {
  return task.is_ongoing === 1 || task.definition.startsOn !== null;
}
