import type { WriteTx } from '@heynixie/core';
import type { ChangeRow, UndoState } from '../types.ts';

// A notice can be undone only while its change is the item's newest, so an undo never reverses
// work that came after it.
export function readUndoState(tx: WriteTx, change: ChangeRow): UndoState {
  const undone = tx.get(
    'SELECT 1 FROM memory_changes WHERE undoes_event_id = ? LIMIT 1',
    change.eventID,
  );

  if (undone !== undefined) {
    return 'undone';
  }

  const newest = tx.get(
    'SELECT event_id FROM memory_changes WHERE item_id = ? ORDER BY seq DESC LIMIT 1',
    change.itemID,
  );

  return newest?.['event_id'] === change.eventID ? 'available' : 'changed-since';
}
