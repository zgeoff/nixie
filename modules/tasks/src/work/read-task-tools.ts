import type { TaskTool } from '../types.ts';
import {
  LIST_PROPOSALS_OPERATION,
  LIST_TASKS_OPERATION,
  NAMED_ONLY_OPERATIONS,
} from './constants.ts';
import type { TaskParts } from './types.ts';

const HELD: ReadonlySet<string> = new Set([
  LIST_TASKS_OPERATION,
  LIST_PROPOSALS_OPERATION,
  ...NAMED_ONLY_OPERATIONS,
]);

// The tools a task may be given now. A server's come and go while nixie runs, so each use asks.
export function readTaskTools(parts: Pick<TaskParts, 'options'>): readonly TaskTool[] {
  const tools = parts.options.listTools();

  const nested = tools.filter(
    (tool) => tool.operation.startsWith('tasks.') && !HELD.has(tool.operation),
  );

  if (nested.length > 0) {
    throw new RangeError(
      `a task may hold only the tasks tools that list, create and stop tasks and the one that lists proposals, so leave these out: ${nested.map((tool) => tool.name).join(', ')}`,
    );
  }

  return tools;
}
