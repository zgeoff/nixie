import { buildOwner } from '@heynixie/storage';
import type { Kysely } from 'kysely';
import type { Projection } from '../types.ts';

export interface NotesTables {
  notes_items: { event_id: string; seq: number; text: string | null; label: string | null };
}

// A synthetic feature's tables: one row per written note, and a placeholder row once a note is
// forgotten, built from the event's clear fields. It keeps note text unsealed, which a real feature
// must not, so tests can find plaintext in the store and prove erasure clears it.
export const NOTES_OWNER = buildOwner<NotesTables>('notes', [
  {
    name: 'create-items',
    up: async (db: Kysely<unknown>) => {
      await db.schema
        .createTable('notes_items')
        .addColumn('event_id', 'text', (column) => column.primaryKey())
        .addColumn('seq', 'integer', (column) => column.notNull())
        .addColumn('text', 'text')
        .addColumn('label', 'text')
        .execute();
    },
  },
]);

export function buildNotesProjection(version: number): Projection<NotesTables> {
  return {
    name: 'items',
    version,
    kinds: ['notes.written'],
    reset: async (db) => {
      await db.deleteFrom('notes_items').execute();
    },
    apply: async (db, event) => {
      const text = event.data['text'];

      await db
        .insertInto('notes_items')
        .values({
          event_id: event.eventID,
          seq: event.seq,
          text: typeof text === 'string' ? text : null,
          label: null,
        })
        .execute();
    },
    forget: async (db, event) => {
      const label = event.clear['label'];

      await db
        .insertInto('notes_items')
        .values({
          event_id: event.eventID,
          seq: event.seq,
          text: null,
          label: typeof label === 'string' ? label : null,
        })
        .onConflict((conflict) =>
          conflict
            .column('event_id')
            .doUpdateSet((eb) => ({ text: null, label: eb.ref('excluded.label') })),
        )
        .execute();
    },
  };
}
