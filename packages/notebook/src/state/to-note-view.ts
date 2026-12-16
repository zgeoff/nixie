import type { ForgottenNoteView, LinkView, NoteContent, NoteRow, NoteView } from '../types.ts';

// content is null only for a forgotten note, which shows no text.
export function toNoteView(
  row: NoteRow,
  content: NoteContent | null,
  links: readonly LinkView[],
  linkedFrom: readonly LinkView[],
): NoteView | ForgottenNoteView {
  if (row.state === 'forgotten' || content === null) {
    return {
      noteID: row.note_id,
      shortID: row.short_id,
      state: 'forgotten',
      version: row.version,
      createdAtMs: row.created_at_ms,
      editedAtMs: row.edited_at_ms,
      forgottenAtMs: row.forgotten_at_ms,
    };
  }

  return {
    noteID: row.note_id,
    shortID: row.short_id,
    state: row.state,
    version: row.version,
    title: content.title,
    body: content.body,
    tags: content.tags,
    isPrivate: row.is_private === 1,
    createdAtMs: row.created_at_ms,
    editedAtMs: row.edited_at_ms,
    retiredAtMs: row.retired_at_ms,
    links,
    linkedFrom,
  };
}
