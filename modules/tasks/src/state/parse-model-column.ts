import type { TaskModel } from '../types.ts';
import { taskModelSchema } from './parse-task-event.ts';

// The model a task's row names, or null for the one tasks run on.
export function parseModelColumn(column: string | null): TaskModel | null {
  return column === null ? null : taskModelSchema.parse(JSON.parse(column));
}
