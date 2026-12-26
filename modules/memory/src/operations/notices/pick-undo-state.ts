import type { UndoState } from '../../types.ts';

export interface ChangeMark {
  readonly change_id: string;
  readonly seq: number;
  readonly undoes: string | null;
}

// A notice can be undone only while its change is the item's newest, so an undo never reverses
// work that came after it.
export function pickUndoState(changeID: string, changes: readonly ChangeMark[]): UndoState {
  if (changes.some((change) => change.undoes === changeID)) {
    return 'undone';
  }

  const newest = changes.reduce<ChangeMark | null>(
    (latest, change) => (latest === null || change.seq > latest.seq ? change : latest),
    null,
  );

  return newest?.change_id === changeID ? 'available' : 'changed-since';
}
