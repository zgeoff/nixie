import type { Store } from '@heynixie/storage';
import type { V1Source } from '@heynixie/v1-import/extension';
import type { V1ReminderSource } from '../types';

const v1Tables = [
  `CREATE TABLE reminders (reminder_id TEXT PRIMARY KEY, short_id TEXT, reminder_hash TEXT, trigger TEXT,
    state TEXT, origin TEXT, set_sequence INTEGER, fired_at INTEGER, updated_sequence INTEGER)`,
  'CREATE TABLE reminder_versions (reminder_hash TEXT PRIMARY KEY, name TEXT, note TEXT, trigger TEXT)',
  `CREATE TABLE trigger_definitions (definition_id TEXT PRIMARY KEY, source_id TEXT, definition_hash TEXT,
    target TEXT, trigger TEXT, hold_slot INTEGER, hold_until INTEGER)`,
  'CREATE TABLE trigger_keys (source_key TEXT PRIMARY KEY, sequence INTEGER)',
  'CREATE TABLE records (sequence INTEGER PRIMARY KEY, recorded_at INTEGER, kind TEXT, content_source TEXT, payload TEXT)',
  'CREATE TABLE reminder_moves (definition_id TEXT PRIMARY KEY)',
  'CREATE TABLE trigger_sources (source_id TEXT PRIMARY KEY)',
];

// A v1-shaped database holding only the tables and columns the reminder importer reads, filled from
// plain v1 data, behind the same read-only surface the general importer hands over.
export function seedV1Source(store: Store, data: V1ReminderSource): V1Source {
  store.transaction((sql) => {
    for (const statement of v1Tables) {
      sql.run(statement);
    }

    for (const row of data.reminders) {
      sql.run(
        'INSERT INTO reminders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        row.reminder_id,
        row.short_id,
        row.reminder_hash,
        row.trigger,
        row.state,
        row.origin,
        row.set_sequence,
        row.fired_at,
        row.updated_sequence,
      );
    }

    for (const row of data.versions) {
      sql.run(
        'INSERT INTO reminder_versions VALUES (?, ?, ?, ?)',
        row.reminder_hash,
        row.name,
        row.note,
        row.trigger,
      );
    }

    for (const row of data.definitions) {
      sql.run(
        'INSERT INTO trigger_definitions VALUES (?, ?, ?, ?, ?, ?, ?)',
        row.definition_id,
        row.source_id,
        row.definition_hash,
        row.target,
        row.trigger,
        row.hold_slot,
        row.hold_until,
      );
    }

    for (const row of data.sourceKeys) {
      sql.run('INSERT INTO trigger_keys VALUES (?, ?)', row.source_key, row.sequence);
    }

    for (const row of data.records) {
      sql.run(
        'INSERT INTO records VALUES (?, ?, ?, ?, ?)',
        row.sequence,
        row.recorded_at,
        row.kind,
        row.content_source,
        row.payload,
      );
    }

    for (let move = 0; move < data.movesCount; move += 1) {
      sql.run('INSERT INTO reminder_moves VALUES (?)', `definition-${move}`);
    }

    for (let cursor = 0; cursor < data.sourcesCount; cursor += 1) {
      sql.run('INSERT INTO trigger_sources VALUES (?)', `source-${cursor}`);
    }
  });

  const head = store.transaction((sql) =>
    sql.get('SELECT coalesce(max(recorded_at), 0) AS recordedAtMs FROM records'),
  );

  const recordedAtMs = Number(head?.['recordedAtMs'] ?? 0);

  return {
    head: { recordedAtMs: Math.max(recordedAtMs, data.headAtMs) },
    all: (text, ...params) => store.transaction((sql) => sql.all(text, ...params)),
    get: (text, ...params) => store.transaction((sql) => sql.get(text, ...params)),
    openSealed: () => Promise.resolve({ kind: 'missing' }),
  };
}
