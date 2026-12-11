import type { TaskSetup } from '@heynixie/tasks/task';
import { match } from 'ts-pattern';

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

// record: a forgotten record or a reset of the conversation; other: any forget of memory
export type CleanupKind = 'record' | 'note' | 'other';

// A forgotten record picks every started task and every definition's task, because any task can
// read any thread with log.read. Any other forget picks a task that reads memory, and a
// definition's task.
export function pickCleanedTaskIDs(
  candidates: readonly CleanupCandidate[],
  kind: CleanupKind,
): readonly string[] {
  return candidates
    .filter((candidate) =>
      match(kind)
        .with('note', () => candidate.setup?.kind === 'definition' || hasNotebookTool(candidate))
        .with(
          'record',
          () => candidate.setup?.kind === 'started' || candidate.setup?.kind === 'definition',
        )
        .with(
          'other',
          () =>
            (candidate.setup?.kind === 'started' &&
              (candidate.setup.options?.memory === 'read' ||
                candidate.setup.options?.memory === 'self_notes')) ||
            candidate.setup?.kind === 'definition',
        )
        .exhaustive(),
    )
    .map((candidate) => candidate.taskID);
}

// A purge acquires the task's imp, which would create a sandbox for a task that has none.
export function isGuestPurged(sandboxCount: number): boolean {
  return sandboxCount > 0;
}
