import type { Projection } from '@heynixie/events';
import type { Schema, Sql } from '@heynixie/storage';

export const KEYED_SCHEMA: Schema = {
  owner: 'keyed',
  revisions: [
    {
      name: 'create-items',
      statements: [
        'CREATE TABLE keyed_items (key TEXT PRIMARY KEY, set_seq INTEGER NOT NULL, value TEXT NOT NULL)',
      ],
    },
  ],
};

interface KeyedRow {
  key: string;
  set_seq: number;
  value: string;
}

export interface KeyedProjection extends Projection {
  readonly readKeyed: (sql: Sql) => KeyedRow[];
}

// Keeps one row per subject, which each keyed.set replaces. forget leaves what apply then forget
// would leave at the erased event's place in order: it clears the row unless a later set wrote it.
export function buildKeyedProjection(version: string): KeyedProjection {
  return {
    owner: 'keyed',
    name: 'items',
    version,
    kinds: ['keyed.set'],
    reset: (sql) => {
      sql.run('DELETE FROM keyed_items');
    },
    apply: (sql, event) => {
      const raw = event.data['value'];
      const value = typeof raw === 'string' ? raw : JSON.stringify(raw);

      sql.run(
        `INSERT INTO keyed_items (key, set_seq, value) VALUES (?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET set_seq = excluded.set_seq, value = excluded.value`,
        event.subject.id,
        event.seq,
        value,
      );
    },
    forget: (sql, event) => {
      sql.run(
        'DELETE FROM keyed_items WHERE key = ? AND set_seq <= ?',
        event.subject.id,
        event.seq,
      );
    },
    readKeyed: (sql) =>
      sql.all('SELECT key, set_seq, value FROM keyed_items ORDER BY key').map((row) => ({
        key: String(row['key']),
        set_seq: Number(row['set_seq']),
        value: String(row['value']),
      })),
  };
}
