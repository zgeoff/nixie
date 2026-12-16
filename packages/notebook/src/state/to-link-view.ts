import type { LinkRow, LinkView } from '../types.ts';

export function toLinkView(row: LinkRow, reason: string | null): LinkView {
  return {
    linkID: row.link_id,
    fromNoteID: row.from_note_id,
    to:
      row.target_kind === 'note'
        ? { kind: 'note', noteID: row.target_id }
        : { kind: 'event', eventID: row.target_id },
    toNoteID: row.target_note_id,
    type: row.type,
    reason,
    atMs: row.at_ms,
  };
}
