import type { PolledTaskTool } from '@heynixie/tasks';

// An operation as a feature declares it: its tool name, when it differs from the default.
interface NamedOperation {
  readonly toolName?: string;
}

// A task's own thread adds these to its capability, so no task picks them as tools.
const ADDED_BY_TASK_THREAD: ReadonlySet<string> = new Set(['tasks.send', 'kernel.withdraw']);

// The tools a task may be given: each operation in the tasks column but those its thread adds
// itself, under the tool name the host lists it by, which maps dots and hyphens to underscores
// unless the operation names its own.
export function pickTaskTools(
  reach: readonly string[],
  operations: Readonly<Record<string, NamedOperation>>,
): PolledTaskTool[] {
  return reach
    .filter((operation) => !ADDED_BY_TASK_THREAD.has(operation))
    .map((operation) => ({
      name: operations[operation]?.toolName ?? operation.replaceAll(/[.-]/gu, '_'),
      operation,
    }));
}
