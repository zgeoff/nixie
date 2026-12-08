import { taskReportToolName } from '@heynixie/tasks/runs';

// The conversation's tools that a call never holds: starting a task, running a worker, and the
// report that ends a task's run.
const callExcludedTools: ReadonlySet<string> = new Set([
  'task.start',
  'worker.run',
  taskReportToolName,
]);

// A call holds the conversation's tool list, less the tools that start work or end a run and those
// the calls feature names, and it adds the tools that only a call holds, such as the one that ends
// it.
export function pickCallTools(
  conversationToolNames: readonly string[],
  addedToolNames: readonly string[],
  excludedToolNames: readonly string[],
): readonly string[] {
  return [
    ...conversationToolNames.filter(
      (tool) =>
        !callExcludedTools.has(tool) &&
        !excludedToolNames.includes(tool) &&
        !addedToolNames.includes(tool),
    ),
    ...addedToolNames,
  ];
}
