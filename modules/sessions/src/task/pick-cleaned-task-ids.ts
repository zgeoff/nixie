import type { TaskSetup } from '@heynixie/tasks/task';

export interface CleanupCandidate {
  readonly taskID: string;
  readonly setup: TaskSetup | null;
}

// A note's text reaches a task only through a notebook tool in the task's own tool list, so a
// forgotten note picks the started tasks that list one, and each definition's task.
function hasNotebookTool(candidate: CleanupCandidate): boolean {
  return (
    candidate.setup?.kind === 'started' &&
    (candidate.setup.options?.tools.some((tool) => tool.startsWith('notebook.')) ?? false)
  );
}

// A forgotten record picks every started task and every definition's task, because any task can
// read any thread with log.read. Any other forget picks a task that reads memory, and a
// definition's task.
export function pickCleanedTaskIDs(
  candidates: readonly CleanupCandidate[],
  isRecord: boolean,
  isNote = false,
): readonly string[] {
  if (isNote) {
    return candidates
      .filter((candidate) => candidate.setup?.kind === 'definition' || hasNotebookTool(candidate))
      .map((candidate) => candidate.taskID);
  }

  if (isRecord) {
    return candidates
      .filter(
        (candidate) =>
          candidate.setup?.kind === 'started' || candidate.setup?.kind === 'definition',
      )
      .map((candidate) => candidate.taskID);
  }

  return candidates
    .filter(
      (candidate) =>
        (candidate.setup?.kind === 'started' &&
          (candidate.setup.options?.memory === 'read' ||
            candidate.setup.options?.memory === 'self_notes')) ||
        candidate.setup?.kind === 'definition',
    )
    .map((candidate) => candidate.taskID);
}

// A purge acquires the task's imp, which would create a sandbox for a task that has none.
export function isGuestPurged(sandboxCount: number): boolean {
  return sandboxCount > 0;
}
