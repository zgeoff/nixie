import type { TaskTool } from '@heynixie/tasks';

// An operation as a feature declares it: its tool name, when it differs from the default.
interface NamedOperation {
  readonly toolName?: string;
}

// The tools a task may be given: each operation in reach outside the tasks feature, under the tool
// name the host lists it by, which maps dots and hyphens to underscores unless the operation names
// its own.
export function pickTaskTools(
  reach: readonly string[],
  operations: Readonly<Record<string, NamedOperation>>,
): TaskTool[] {
  return reach
    .filter((operation) => !operation.startsWith('tasks.'))
    .map((operation) => ({
      name: operations[operation]?.toolName ?? operation.replaceAll(/[.-]/gu, '_'),
      operation,
    }));
}
