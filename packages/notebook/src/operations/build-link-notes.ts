import { operation } from '@heynixie/core';
import type { Operation, Reference, WriteTx } from '@heynixie/core';
import { EVENT_TARGET_TYPE, NOTE_SUBJECT_TYPE } from '../constants.ts';
import { parseLinkNotesInput } from '../inputs/parse-link-notes-input.ts';
import type { LinkNotesInput, LinkNotesOutput, LinkTarget } from '../types.ts';
import { hasPartOfPath } from './has-part-of-path.ts';
import type { PartOfEdge } from './has-part-of-path.ts';
import { readVisibleNote } from './read-visible-note.ts';

// Links a note to another visible note or to any event. A link to a note carries a 'copies'
// reference to it, so forgetting that note erases the link and its reason. A part-of link that
// would make a note part of itself, through any chain, is refused.
export function buildLinkNotes(): Operation<LinkNotesInput, LinkNotesOutput> {
  return operation<LinkNotesInput, LinkNotesOutput>({
    parse: parseLinkNotesInput,

    run(tx, input) {
      const from = readVisibleNote(tx, input.fromNoteID);

      if (from === undefined || from.state === 'forgotten') {
        return { kind: 'not-found', which: 'from' };
      }

      let to: LinkTarget = input.to;

      if (to.kind === 'note') {
        const target = readVisibleNote(tx, to.noteID);

        if (target === undefined || target.state === 'forgotten') {
          return { kind: 'not-found', which: 'to' };
        }

        if (target.note_id === from.note_id) {
          return { kind: 'same-note' };
        }

        to = { kind: 'note', noteID: target.note_id };

        if (
          input.type === 'part-of' &&
          hasPartOfPath(readPartOfEdges(tx), target.note_id, from.note_id)
        ) {
          return { kind: 'cycle' };
        }
      }

      const targetID = to.kind === 'note' ? to.noteID : to.eventID;

      const existing = tx.get(
        'SELECT link_id FROM notebook_links WHERE from_note_id = ? AND target_kind = ? AND target_id = ? AND type = ?',
        from.note_id,
        to.kind,
        targetID,
        input.type,
      );

      if (existing !== undefined && typeof existing['link_id'] === 'string') {
        return { kind: 'already-linked', linkID: existing['link_id'] };
      }

      const reference: Reference =
        to.kind === 'note'
          ? { role: 'copies', target: { type: NOTE_SUBJECT_TYPE, id: to.noteID } }
          : { role: 'cites', target: { type: EVENT_TARGET_TYPE, id: to.eventID } };

      const appended = tx.append({
        kind: 'notebook.linked',
        subject: { type: NOTE_SUBJECT_TYPE, id: from.note_id },
        references: [reference],
        payload: { to: { ...to }, type: input.type, reason: input.reason ?? null },
      });

      return { kind: 'linked', linkID: appended.eventID };
    },
  });
}

function readPartOfEdges(tx: WriteTx): PartOfEdge[] {
  return tx
    .all(
      "SELECT from_note_id, target_id FROM notebook_links WHERE type = 'part-of' AND target_kind = 'note'",
    )
    .flatMap((row) =>
      typeof row['from_note_id'] === 'string' && typeof row['target_id'] === 'string'
        ? [{ fromNoteID: row['from_note_id'], toNoteID: row['target_id'] }]
        : [],
    );
}
