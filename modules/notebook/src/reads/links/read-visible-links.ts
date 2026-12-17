import type { ReadTx } from '@heynixie/kernel';
import { isNoteVisible } from '../../decide/is-note-visible.ts';
import type { NotebookOwnTables, NotebookScope } from '../../types.ts';
import type { LinkView } from '../../views/note-view-schema.ts';
import { toNoteID } from '../../views/to-note-id.ts';
import { readNoteRow } from '../read-note-row.ts';
import { probePrivateVersionEvent } from './probe-private-version-event.ts';
import { readLinkReason } from './read-link-reason.ts';

export interface VisibleLinks {
  readonly links: readonly LinkView[];
  readonly linkedFrom: readonly LinkView[];
}

// The links at or to a note whose other note, or the note owning the cited event, the actor may see
// and is not forgotten, so a link never names or describes a hidden note. A link to a version
// written while its note was private stays the assistant's. Only kept reasons open.
export async function readVisibleLinks(
  tx: ReadTx<NotebookScope>,
  noteID: string,
  isAssistant: boolean,
): Promise<VisibleLinks> {
  const outgoing = await tx.db
    .selectFrom('notebook_links')
    .selectAll()
    .where('from_note_id', '=', noteID)
    .orderBy('at_ms')
    .orderBy('link_id')
    .execute();

  const links: LinkView[] = [];

  for (const link of outgoing) {
    const isShown = await probeOutgoingLink(tx, link, isAssistant);

    if (isShown) {
      const reason = await readLinkReason(tx, link.link_id);

      links.push(toLinkView(link, reason));
    }
  }

  const incoming = await tx.db
    .selectFrom('notebook_links')
    .selectAll()
    .where('target_kind', '=', 'note')
    .where('target_id', '=', noteID)
    .orderBy('at_ms')
    .orderBy('link_id')
    .execute();

  const linkedFrom: LinkView[] = [];

  for (const link of incoming) {
    const isShown = await probeOtherNote(tx, link.from_note_id, isAssistant);

    if (isShown) {
      const reason = await readLinkReason(tx, link.link_id);

      linkedFrom.push(toLinkView(link, reason));
    }
  }

  return { links, linkedFrom };
}

type LinkRow = NotebookOwnTables['notebook_links'];

async function probeOutgoingLink(
  tx: ReadTx<NotebookScope>,
  link: LinkRow,
  isAssistant: boolean,
): Promise<boolean> {
  if (link.target_note_id !== null) {
    const isNoteShown = await probeOtherNote(tx, link.target_note_id, isAssistant);

    if (!isNoteShown) {
      return false;
    }
  }

  if (link.target_kind === 'note' || isAssistant) {
    return true;
  }

  const isPrivateVersion = await probePrivateVersionEvent(tx, link.target_id);

  return !isPrivateVersion;
}

async function probeOtherNote(
  tx: ReadTx<NotebookScope>,
  noteID: string,
  isAssistant: boolean,
): Promise<boolean> {
  const row = await readNoteRow(tx, noteID);

  return row !== undefined && row.state !== 'forgotten' && isNoteVisible(isAssistant, row);
}

function toLinkView(row: LinkRow, reason: string | null): LinkView {
  return {
    linkID: row.link_id,
    fromNoteID: toNoteID(row.from_note_id),
    to:
      row.target_kind === 'note'
        ? { kind: 'note', noteID: toNoteID(row.target_id) }
        : { kind: 'event', eventID: row.target_id },
    toNoteID: row.target_note_id === null ? null : toNoteID(row.target_note_id),
    type: row.type,
    reason,
    atMs: row.at_ms,
  };
}
