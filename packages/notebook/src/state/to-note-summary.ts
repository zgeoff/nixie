import type { NoteContent, NoteRow, NoteSummary } from '../types.ts';

// content is null only for a forgotten note, which shows no title and no tags.
export function toNoteSummary(row: NoteRow, content: NoteContent | null): NoteSummary {
  return {
    noteID: row.note_id,
    shortID: row.short_id,
    state: row.state,
    version: row.version,
    title: content?.title ?? null,
    tags: content?.tags ?? [],
    isPrivate: row.is_private === 1,
    editedAtMs: row.edited_at_ms,
  };
}
