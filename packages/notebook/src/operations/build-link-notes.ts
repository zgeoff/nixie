import { operation } from '@heynixie/core';
import type { Operation, Reference, WriteTx } from '@heynixie/core';
import { EVENT_TARGET_TYPE, NOTE_SUBJECT_TYPE } from '../constants.ts';
import { parseLinkNotesInput } from '../inputs/parse-link-notes-input.ts';
import { isNoteVisible } from '../state/is-note-visible.ts';
import type { LinkNotesInput, LinkNotesOutput, LinkTarget } from '../types.ts';
import { hasPartOfPath } from './has-part-of-path.ts';
import type { PartOfEdge } from './has-part-of-path.ts';
import { isPrivateVersionEvent } from './is-private-version-event.ts';
import { readEventNote } from './read-event-note.ts';
import { readVisibleNote } from './read-visible-note.ts';

// A link to a note, or to an event of a note, carries a 'copies' reference to that note, so
// forgetting it erases the link and its reason. A hidden note's event reads as missing. A part-of link that
// would make a note part of itself, through any chain, is refused.
export function buildLinkNotes(): Operation<LinkNotesInput, LinkNotesOutput> {
  return operation<LinkNotesInput, LinkNotesOutput>({
    parse: parseLinkNotesInput,

    run(tx, input) {
      const from = readVisibleNote(tx, input.fromNoteID);

      if (from === undefined || from.state === 'forgotten') {
        return { kind: 'not-found', which: 'from', noteIDs: [] };
      }

      let to: LinkTarget = input.to;

      if (to.kind === 'note') {
        const target = readVisibleNote(tx, to.noteID);

        if (target === undefined || target.state === 'forgotten') {
          return { kind: 'not-found', which: 'to', noteIDs: [from.note_id] };
        }

        if (target.note_id === from.note_id) {
          return { kind: 'same-note', noteIDs: [from.note_id] };
        }

        to = { kind: 'note', noteID: target.note_id };

        if (
          input.type === 'part-of' &&
          hasPartOfPath(readPartOfEdges(tx), target.note_id, from.note_id)
        ) {
          return { kind: 'cycle', noteIDs: [from.note_id, target.note_id] };
        }
      }

      const citedEventID = to.kind === 'event' ? to.eventID : undefined;
      const owner = citedEventID === undefined ? undefined : readEventNote(tx, citedEventID);

      if (
        citedEventID !== undefined &&
        owner !== undefined &&
        (owner.state === 'forgotten' ||
          !isNoteVisible(tx.actor.role, owner) ||
          (tx.actor.role !== 'assistant' && isPrivateVersionEvent(tx, citedEventID)))
      ) {
        return { kind: 'not-found', which: 'to', noteIDs: [from.note_id] };
      }

      const noteIDs =
        to.kind === 'note'
          ? [from.note_id, to.noteID]
          : [from.note_id, ...(owner === undefined ? [] : [owner.note_id])];

      const targetID = to.kind === 'note' ? to.noteID : to.eventID;

      const existing = tx.get(
        'SELECT link_id FROM notebook_links WHERE from_note_id = ? AND target_kind = ? AND target_id = ? AND type = ?',
        from.note_id,
        to.kind,
        targetID,
        input.type,
      );

      if (existing !== undefined && typeof existing['link_id'] === 'string') {
        return { kind: 'already-linked', linkID: existing['link_id'], noteIDs };
      }

      const references: Reference[] =
        to.kind === 'note'
          ? [{ role: 'copies', target: { type: NOTE_SUBJECT_TYPE, id: to.noteID } }]
          : [
              { role: 'cites', target: { type: EVENT_TARGET_TYPE, id: to.eventID } },
              ...(owner === undefined
                ? []
                : [{ role: 'copies', target: { type: NOTE_SUBJECT_TYPE, id: owner.note_id } }]),
            ];

      const appended = tx.append({
        kind: 'notebook.linked',
        subject: { type: NOTE_SUBJECT_TYPE, id: from.note_id },
        references,
        payload: { to: { ...to }, type: input.type, reason: input.reason ?? null },
      });

      return { kind: 'linked', linkID: appended.eventID, noteIDs };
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
