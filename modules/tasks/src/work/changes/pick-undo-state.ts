import type { TaskChangeRow, TaskItemRow } from '../../types.ts';

// available: an undo takes it back now. changed-since: something came after it, or the task has ended
// by itself, so an undo would take back more than this change.
export type UndoState = 'available' | 'undone' | 'changed-since';

export function pickUndoState(
  change: Pick<TaskChangeRow, 'change_id' | 'kind' | 'is_undone'>,
  latestID: string | null,
  state: TaskItemRow['state'],
): UndoState {
  if (change.is_undone === 1) {
    return 'undone';
  }

  const wanted = change.kind === 'removed' ? 'stopped' : 'open';

  return change.change_id === latestID && state === wanted ? 'available' : 'changed-since';
}
