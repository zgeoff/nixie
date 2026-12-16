import type { WriteTx } from '@heynixie/core';

// Whether an event is a version, or the history record a version was copied from, that was written
// while its note was private. Its text stays the assistant's even after the note becomes public, so
// a link to it stays hidden from every other actor.
export function isPrivateVersionEvent(tx: WriteTx, eventID: string): boolean {
  const found = tx.get(
    'SELECT 1 FROM notebook_versions WHERE is_private = 1 AND (event_id = ? OR copied_from = ?) LIMIT 1',
    eventID,
    eventID,
  );

  return found !== undefined;
}
