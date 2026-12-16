import type { NoteContent, VersionRow, VersionView } from '../types.ts';

// content is null for a version the reader may not see the text of, and for a forgotten note.
export function toVersionView(row: VersionRow, content: NoteContent | null): VersionView {
  return {
    version: row.version,
    eventID: row.event_id,
    atMs: row.at_ms,
    actorID: row.actor_id,
    isPrivate: row.is_private === 1,
    title: content?.title ?? null,
    body: content?.body ?? null,
    tags: content?.tags ?? null,
  };
}
