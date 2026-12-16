import type { Projection } from '@heynixie/events';
import type { Schema, Sql } from '@heynixie/storage';

// A synthetic feature's tables and projection: one row per written note, and a placeholder row
// once a note is forgotten, built from the event's open part. It keeps note text unsealed, which a
// real feature must not, so tests can find plaintext in the store files and prove erasure clears it.
export const NOTES_SCHEMA: Schema = {
  owner: 'notes',
  revisions: [
    {
      name: 'create-items',
      statements: [
        'CREATE TABLE notes_items (event_id TEXT PRIMARY KEY, seq INTEGER NOT NULL, text TEXT, label TEXT)',
      ],
    },
  ],
};

interface NoteRow {
  event_id: string;
  seq: number;
  text: string | null;
  label: string | null;
}

export interface NotesProjection extends Projection {
  readonly readNotes: (sql: Sql) => NoteRow[];
}

export function buildNotesProjection(version: string): NotesProjection {
  return {
    owner: 'notes',
    name: 'items',
    version,
    kinds: ['notes.written'],
    reset: (sql) => {
      sql.run('DELETE FROM notes_items');
    },
    apply: (sql, event) => {
      const text = event.data['text'];
      const storedText = typeof text === 'string' ? text : null;

      sql.run(
        'INSERT INTO notes_items (event_id, seq, text, label) VALUES (?, ?, ?, ?)',
        event.eventID,
        event.seq,
        storedText,
        null,
      );
    },
    forget: (sql, event) => {
      const label = event.open?.['label'];
      const storedLabel = typeof label === 'string' ? label : null;

      sql.run(
        `INSERT INTO notes_items (event_id, seq, text, label) VALUES (?, ?, NULL, ?)
         ON CONFLICT (event_id) DO UPDATE SET text = NULL, label = excluded.label`,
        event.eventID,
        event.seq,
        storedLabel,
      );
    },
    readNotes: (sql) =>
      sql.all('SELECT event_id, seq, text, label FROM notes_items ORDER BY seq').map((row) => ({
        event_id: String(row['event_id']),
        seq: Number(row['seq']),
        text: typeof row['text'] === 'string' ? row['text'] : null,
        label: typeof row['label'] === 'string' ? row['label'] : null,
      })),
  };
}
