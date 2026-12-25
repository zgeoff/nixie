import type { TaskTool } from '../types.ts';
import { LIST_TASKS_OPERATION } from './constants.ts';
import type { TaskParts } from './types.ts';

// The tools a task may be given now. A server's come and go while nixie runs, so each use asks.
export function readTaskTools(parts: Pick<TaskParts, 'options'>): readonly TaskTool[] {
  const tools = parts.options.listTools();

  const nested = tools.filter(
    (tool) => tool.operation.startsWith('tasks.') && tool.operation !== LIST_TASKS_OPERATION,
  );

  if (nested.length > 0) {
    throw new RangeError(
      `leave the tasks tools out of the tools a task may hold, so a task never creates or steers a task: ${nested.map((tool) => tool.name).join(', ')}`,
    );
  }

  return tools;
}
