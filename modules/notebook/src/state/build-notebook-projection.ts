import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { match } from 'ts-pattern';
import {
  EDITED_KIND,
  LINKED_KIND,
  NOTE_SUBJECT_TYPE,
  RETIRED_KIND,
  WRITTEN_KIND,
} from '../constants.ts';
import type { NotebookKit, NotebookTables } from '../types.ts';
import { collectCopiedFrom } from './collect-copied-from.ts';
import { parseLinkedPayload } from './parse-linked-payload.ts';
import { readPayloadPrivacy } from './read-payload-privacy.ts';

// Reads only the event and the notebook's own tables, never the clock, so a rebuild gives the same
// rows. Privacy comes from the sealed content as each version is applied, and a forget drops it,
// so a forgotten note keeps no record of whether it was private.
export function buildNotebookProjection(kit: NotebookKit): Projection<NotebookTables> {
  return kit.projection({
    name: 'notes',
    version: '1',
    kinds: [WRITTEN_KIND, EDITED_KIND, RETIRED_KIND, LINKED_KIND],
    reset: async (db) => {
      await db.deleteFrom('notebook_notes').execute();
      await db.deleteFrom('notebook_version_privacy').execute();
      await db.deleteFrom('notebook_links').execute();
      await db.deleteFrom('notebook_note_events').execute();
      await db.deleteFrom('notebook_copies').execute();
    },
    apply: async (db, event) => {
      await writeEventOwnership(db, event);

      await match(event.kind)
        .with(WRITTEN_KIND, EDITED_KIND, () => writeVersion(db, event, readPayloadPrivacy(event)))
        .with(RETIRED_KIND, () => writeRetired(db, event))
        .with(LINKED_KIND, () => writeLink(db, event))
        .otherwise(() => Promise.resolve());
    },
    forget: (db, event) => forgetEvent(db, event),
  });
}

// Records which note an event belongs to, and the history events it was copied from, so a link to
// one of the note's events, or to a record copied into it, resolves to the note. Forget writes the
// same rows from the envelope, so a rebuild and the live path agree.
type Db = Transaction<NotebookTables>;

async function writeEventOwnership(db: Db, event: EventEnvelope): Promise<void> {
  await db
    .insertInto('notebook_note_events')
    .values({ event_id: event.eventID, note_id: event.subject.id })
    .onConflict((conflict) => conflict.doNothing())
    .execute();

  for (const source of collectCopiedFrom(event)) {
    await db
      .insertInto('notebook_copies')
      .values({ event_id: event.eventID, note_id: event.subject.id, copied_from: source })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
}

async function writeVersion(db: Db, event: EventEnvelope, isPrivate: boolean): Promise<void> {
  const flag = isPrivate ? 1 : 0;

  await db
    .insertInto('notebook_notes')
    .values({
      note_id: event.subject.id,
      state: 'active',
      is_private: flag,
      created_at_ms: event.atMs,
      edited_at_ms: event.atMs,
      retired_at_ms: null,
      forgotten_at_ms: null,
    })
    .onConflict((conflict) =>
      conflict.column('note_id').doUpdateSet({ is_private: flag, edited_at_ms: event.atMs }),
    )
    .execute();

  await db
    .insertInto('notebook_version_privacy')
    .values({
      event_id: event.eventID,
      note_id: event.subject.id,
      is_private: flag,
      copied_from: collectCopiedFrom(event).at(0) ?? null,
    })
    .execute();
}

async function writeRetired(db: Db, event: EventEnvelope): Promise<void> {
  await db
    .updateTable('notebook_notes')
    .set({ state: 'retired', retired_at_ms: event.atMs })
    .where('note_id', '=', event.subject.id)
    .where('state', '=', 'active')
    .execute();
}

type ProjectedEvent = Parameters<Projection<NotebookTables>['apply']>[1];

async function writeLink(db: Db, event: ProjectedEvent): Promise<void> {
  const linked = parseLinkedPayload(event.data);

  if (linked === null) {
    throw new Error(`notebook link ${event.eventID} holds no link`);
  }

  await db
    .insertInto('notebook_links')
    .values({
      link_id: event.eventID,
      from_note_id: event.subject.id,
      target_kind: linked.to.kind,
      target_id: linked.to.kind === 'note' ? linked.to.noteID : linked.to.eventID,
      type: linked.type,
      at_ms: event.atMs,
      copied_from: collectCopiedFrom(event).at(0) ?? null,
      target_note_id: findTargetNote(event),
    })
    .execute();
}

// The note a link points at, or the note that owns the event it cites; null for an event outside
// the notebook.
function findTargetNote(event: EventEnvelope): string | null {
  const reference = event.references.find(
    (candidate) => candidate.role === 'copies' && candidate.target.type === NOTE_SUBJECT_TYPE,
  );

  return reference?.target.id ?? null;
}

// An erased version leaves a forgotten stub built from the envelope alone, so a rebuild and the live
// path agree. An erased link goes. Only a whole-note forget erases a retirement, and the stub
// already drops it.
async function forgetEvent(db: Db, event: EventEnvelope): Promise<void> {
  if (event.subject.type !== NOTE_SUBJECT_TYPE) {
    return;
  }

  await writeEventOwnership(db, event);

  if (event.kind === LINKED_KIND) {
    await db.deleteFrom('notebook_links').where('link_id', '=', event.eventID).execute();

    return;
  }

  if (event.kind !== WRITTEN_KIND && event.kind !== EDITED_KIND) {
    return;
  }

  const forgottenAtMs = event.payload.kind === 'erased' ? event.payload.erasedAtMs : null;

  await db
    .insertInto('notebook_notes')
    .values({
      note_id: event.subject.id,
      state: 'forgotten',
      is_private: 0,
      created_at_ms: event.atMs,
      edited_at_ms: event.atMs,
      retired_at_ms: null,
      forgotten_at_ms: forgottenAtMs,
    })
    .onConflict((conflict) =>
      conflict.column('note_id').doUpdateSet((update) => ({
        state: 'forgotten',
        is_private: 0,
        retired_at_ms: null,
        forgotten_at_ms: update.ref('excluded.forgotten_at_ms'),
        created_at_ms: sql`min(notebook_notes.created_at_ms, ${event.atMs})`,
        edited_at_ms: sql`max(notebook_notes.edited_at_ms, ${event.atMs})`,
      })),
    )
    .execute();

  await db
    .insertInto('notebook_version_privacy')
    .values({
      event_id: event.eventID,
      note_id: event.subject.id,
      is_private: 0,
      copied_from: collectCopiedFrom(event).at(0) ?? null,
    })
    .onConflict((conflict) => conflict.column('event_id').doUpdateSet({ is_private: 0 }))
    .execute();
}
