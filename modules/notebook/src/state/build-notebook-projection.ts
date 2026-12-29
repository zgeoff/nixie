import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import {
  EDITED_KIND,
  LINKED_KIND,
  NOTE_READ_KIND,
  PRIVATE_OPENED_KIND,
  RETIRED_KIND,
  UNLINKED_KIND,
  WRITTEN_KIND,
} from '../constants.ts';
import { parseNoteContent } from '../notes/parse-note-content.ts';
import type { NotebookOwnTables, NotebookTables } from '../types.ts';
import { parseLinkClear } from './parse-link-clear.ts';
import type { LinkClear } from './parse-link-clear.ts';

// Reads only the event and the notebook's own tables, never the clock, so a rebuild gives the same
// rows. Whether a note is private and when it retires come from the sealed content of its current
// version.
export function buildNotebookProjection(): Projection<NotebookTables> {
  return {
    name: 'notes',
    version: 3,
    kinds: [
      WRITTEN_KIND,
      EDITED_KIND,
      RETIRED_KIND,
      LINKED_KIND,
      UNLINKED_KIND,
      NOTE_READ_KIND,
      PRIVATE_OPENED_KIND,
    ],
    reset: async (db) => {
      await toOwnTables(db).deleteFrom('notebook_notes').execute();
      await toOwnTables(db).deleteFrom('notebook_links').execute();
    },
    apply: (db, event) => applyEvent(toOwnTables(db), event),
    forget: (db, envelope) => forgetEvent(toOwnTables(db), envelope),
  };
}

type Db = Transaction<NotebookOwnTables>;

function toOwnTables(db: Transaction<NotebookTables>): Db {
  return db;
}

type ProjectedEvent = Parameters<Projection<NotebookTables>['apply']>[1];

function applyEvent(db: Db, event: ProjectedEvent): Promise<void> {
  const noteID = event.subject.id;

  return match(event.kind)
    .with(WRITTEN_KIND, EDITED_KIND, () => writeVersion(db, event))
    .with(RETIRED_KIND, () => writeNoteTime(db, noteID, { retire_at_ms: null }))
    .with(NOTE_READ_KIND, () => writeNoteTime(db, noteID, { read_at_ms: event.atMs }))
    .with(LINKED_KIND, () => writeLink(db, event))
    .with(UNLINKED_KIND, () => removeLink(db, noteID, parseLinkClear(event.kind, event.clear)))
    .otherwise(() => Promise.resolve());
}

async function writeVersion(db: Db, event: ProjectedEvent): Promise<void> {
  const content = parseNoteContent(event.kind, event.data);

  const fields = {
    edited_at_ms: event.atMs,
    is_private: content.isPrivate ? 1 : 0,
    retire_at_ms: content.retire?.atMs ?? null,
  };

  await db
    .insertInto('notebook_notes')
    .values({ note_id: event.subject.id, ...fields, opened_at_ms: null, read_at_ms: null })
    .onConflict((conflict) => conflict.column('note_id').doUpdateSet(fields))
    .execute();

  const removed = (content.checklist ?? []).flatMap((item, index) =>
    item.isRemoved === true ? [index + 1] : [],
  );

  if (removed.length > 0) {
    await db
      .deleteFrom('notebook_links')
      .where('from_id', '=', event.subject.id)
      .where('item', 'in', removed)
      .execute();
  }
}

type NoteTime = { readonly retire_at_ms: null } | { readonly read_at_ms: number };

async function writeNoteTime(db: Db, noteID: string, time: NoteTime): Promise<void> {
  await db.updateTable('notebook_notes').set(time).where('note_id', '=', noteID).execute();
}

// A second link between the same ends with the same type takes the place of the first.
async function writeLink(db: Db, event: ProjectedEvent): Promise<void> {
  const link = parseLinkClear(event.kind, event.clear);

  await removeLink(db, event.subject.id, link);

  await db
    .insertInto('notebook_links')
    .values({
      event_id: event.eventID,
      from_id: event.subject.id,
      item: link.item,
      to_type: link.to.type,
      to_id: link.to.id,
      type: link.type,
      at_ms: event.atMs,
    })
    .execute();
}

async function removeLink(db: Db, fromID: string, link: LinkClear): Promise<void> {
  const operator = link.item === null ? 'is' : '=';

  await db
    .deleteFrom('notebook_links')
    .where('from_id', '=', fromID)
    .where('item', operator, link.item)
    .where('to_type', '=', link.to.type)
    .where('to_id', '=', link.to.id)
    .where('type', '=', link.type)
    .execute();
}

// A forget erases every event of the note, so its row and its own links go. A link from another note
// stays and reads as gone.
async function forgetEvent(db: Db, envelope: EventEnvelope): Promise<void> {
  if (envelope.kind === WRITTEN_KIND || envelope.kind === EDITED_KIND) {
    await db.deleteFrom('notebook_notes').where('note_id', '=', envelope.subject.id).execute();
  }

  if (envelope.kind === LINKED_KIND) {
    await db.deleteFrom('notebook_links').where('event_id', '=', envelope.eventID).execute();
  }
}
