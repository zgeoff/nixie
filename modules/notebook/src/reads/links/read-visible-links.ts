import type { PayloadOpened, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { isNoteVisible } from '../../decide/is-note-visible.ts';
import type { NotebookOwnTables, NotebookScope } from '../../types.ts';
import type { LinkView } from '../../views/note-view-schema.ts';
import { toNoteID } from '../../views/to-note-id.ts';
import { selectNoteRows, toNoteRow } from '../read-note-row.ts';
import type { JoinedNoteRow } from '../read-note-row.ts';
import { parseLinkReason } from './parse-link-reason.ts';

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
  const outgoing = await readOutgoingLinks(tx, noteID, isAssistant);
  const incoming = await readIncomingLinks(tx, noteID, isAssistant);
  const payloads = await tx.readPayloads([...outgoing, ...incoming].map((link) => link.link_id));

  return {
    links: outgoing.map((link) => toLinkView(link, payloads)),
    linkedFrom: incoming.map((link) => toLinkView(link, payloads)),
  };
}

type LinkRow = NotebookOwnTables['notebook_links'];

async function readOutgoingLinks(
  tx: ReadTx<NotebookScope>,
  noteID: string,
  isAssistant: boolean,
): Promise<LinkRow[]> {
  const links = await tx.db
    .selectFrom('notebook_links')
    .selectAll()
    .where('from_note_id', '=', noteID)
    .orderBy('at_ms')
    .orderBy('link_id')
    .execute();

  if (links.length === 0) {
    return [];
  }

  const targets = await selectNoteRows(tx)
    .where('notes.note_id', 'in', (eb) =>
      eb.selectFrom('notebook_links').select('target_note_id').where('from_note_id', '=', noteID),
    )
    .execute();

  const shownIDs = collectShownNoteIDs(targets, isAssistant);
  const privateIDs = isAssistant ? new Set<string>() : await readPrivateVersionEventIDs(tx, noteID);

  return links.filter(
    (link) =>
      (link.target_note_id === null || shownIDs.has(link.target_note_id)) &&
      (link.target_kind === 'note' || !privateIDs.has(link.target_id)),
  );
}

function collectShownNoteIDs(
  rows: readonly JoinedNoteRow[],
  isAssistant: boolean,
): ReadonlySet<string> {
  const shown = rows
    .map((row) => toNoteRow(row))
    .filter((note) => note.state !== 'forgotten' && isNoteVisible(isAssistant, note));

  return new Set(shown.map((note) => note.noteID));
}

// The events the note cites that are a version, or the history record a version was copied from,
// written while its note was private.
async function readPrivateVersionEventIDs(
  tx: ReadTx<NotebookScope>,
  noteID: string,
): Promise<ReadonlySet<string>> {
  const cited = tx.db
    .selectFrom('notebook_links')
    .select('target_id')
    .where('from_note_id', '=', noteID)
    .where('target_kind', '=', 'event');

  const rows = await tx.db
    .selectFrom('notebook_version_privacy')
    .select(['event_id', 'copied_from'])
    .where('is_private', '=', 1)
    .where((where) => where.or([where('event_id', 'in', cited), where('copied_from', 'in', cited)]))
    .execute();

  return new Set(rows.flatMap((row) => [row.event_id, row.copied_from ?? row.event_id]));
}

async function readIncomingLinks(
  tx: ReadTx<NotebookScope>,
  noteID: string,
  isAssistant: boolean,
): Promise<LinkRow[]> {
  const links = await tx.db
    .selectFrom('notebook_links')
    .selectAll()
    .where('target_kind', '=', 'note')
    .where('target_id', '=', noteID)
    .orderBy('at_ms')
    .orderBy('link_id')
    .execute();

  if (links.length === 0) {
    return [];
  }

  const sources = await selectNoteRows(tx)
    .where('notes.note_id', 'in', (eb) =>
      eb
        .selectFrom('notebook_links')
        .select('from_note_id')
        .where('target_kind', '=', 'note')
        .where('target_id', '=', noteID),
    )
    .execute();

  const shownIDs = collectShownNoteIDs(sources, isAssistant);

  return links.filter((link) => shownIDs.has(link.from_note_id));
}

function toLinkView(row: LinkRow, payloads: ReadonlyMap<string, PayloadOpened>): LinkView {
  const opened = payloads.get(row.link_id);

  invariant(opened !== undefined, 'a batch holds an entry for each ID it was given');

  return {
    linkID: row.link_id,
    fromNoteID: toNoteID(row.from_note_id),
    to:
      row.target_kind === 'note'
        ? { kind: 'note', noteID: toNoteID(row.target_id) }
        : { kind: 'event', eventID: row.target_id },
    toNoteID: row.target_note_id === null ? null : toNoteID(row.target_note_id),
    type: row.type,
    reason: parseLinkReason(opened, row.link_id),
    atMs: row.at_ms,
  };
}
