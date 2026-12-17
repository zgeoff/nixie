import type { WriteTx } from '@heynixie/core';
import { isNoteVisible } from '../state/is-note-visible.ts';
import { parseLinkRow } from '../state/parse-link-row.ts';
import { parseNoteRow } from '../state/parse-note-row.ts';
import { toLinkView } from '../state/to-link-view.ts';
import type { LinkView } from '../types.ts';
import { isPrivateVersionEvent } from './is-private-version-event.ts';
import { readLinkReason } from './read-link-reason.ts';

export interface VisibleLinks {
  readonly links: readonly LinkView[];
  readonly linkedFrom: readonly LinkView[];
}

// The links at or to a note whose other note, or the note owning the cited event, the actor may see
// and is not forgotten, so a link never names or describes a hidden note. A link to a version
// written while its note was private stays the assistant's. Only kept reasons open.
export function readVisibleLinks(tx: WriteTx, noteID: string): VisibleLinks {
  const links = tx
    .all('SELECT * FROM notebook_links WHERE from_note_id = ? ORDER BY at_ms, link_id', noteID)
    .map((row) => parseLinkRow(row))
    .filter((link) => link.target_note_id === null || probeOtherNote(tx, link.target_note_id))
    .filter(
      (link) =>
        link.target_kind === 'note' ||
        tx.actor.role === 'assistant' ||
        !isPrivateVersionEvent(tx, link.target_id),
    )
    .map((link) => toLinkView(link, readLinkReason(tx, link.link_id)));

  const linkedFrom = tx
    .all(
      "SELECT * FROM notebook_links WHERE target_kind = 'note' AND target_id = ? ORDER BY at_ms, link_id",
      noteID,
    )
    .map((row) => parseLinkRow(row))
    .filter((link) => probeOtherNote(tx, link.from_note_id))
    .map((link) => toLinkView(link, readLinkReason(tx, link.link_id)));

  return { links, linkedFrom };
}

function probeOtherNote(tx: WriteTx, noteID: string): boolean {
  const found = tx.get('SELECT * FROM notebook_notes WHERE note_id = ?', noteID);

  if (found === undefined) {
    return false;
  }

  const row = parseNoteRow(found);

  return row.state !== 'forgotten' && isNoteVisible(tx.actor.role, row);
}
