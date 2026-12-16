import type { Store } from '@heynixie/storage';
import type { V1Source } from '@heynixie/v1-import/extension';
import type { V1TaskSource } from '../types';

const v1Tables = [
  `CREATE TABLE tasks (task_id TEXT PRIMARY KEY, is_conversation INTEGER, state TEXT, definition_id TEXT,
    created_sequence INTEGER, read_cursor INTEGER)`,
  'CREATE TABLE task_runs (run_id INTEGER PRIMARY KEY, task_id TEXT, ended_sequence INTEGER)',
  'CREATE TABLE task_messages (message_id INTEGER PRIMARY KEY, to_task TEXT, sent_sequence INTEGER)',
  'CREATE TABLE task_waits (wait_id INTEGER PRIMARY KEY, task_id TEXT, wait_state TEXT)',
  `CREATE TABLE timers (timer_id INTEGER PRIMARY KEY, task_id TEXT, fired_sequence INTEGER,
    withdrawn_sequence INTEGER)`,
  `CREATE TABLE task_definition_versions (definition_hash TEXT PRIMARY KEY, definition_id TEXT, form TEXT,
    files TEXT)`,
  `CREATE TABLE trigger_definitions (definition_id TEXT PRIMARY KEY, definition_hash TEXT, target TEXT,
    trigger TEXT, after INTEGER, hold_slot INTEGER)`,
  'CREATE TABLE trigger_keys (source_key TEXT PRIMARY KEY)',
];

// A v1-shaped database holding only the tables and columns the tasks importer reads, filled from
// plain v1 data, behind the same read-only surface the general importer hands over. Each fired
// definition gets one schedule fire key.
export function seedV1TaskSource(store: Store, data: V1TaskSource, headAtMs: number): V1Source {
  store.transaction((sql) => {
    for (const statement of v1Tables) {
      sql.run(statement);
    }

    for (const row of data.tasks) {
      sql.run(
        'INSERT INTO tasks VALUES (?, ?, ?, ?, ?, ?)',
        row.task_id,
        row.is_conversation,
        row.state,
        row.definition_id,
        row.created_sequence,
        row.read_cursor,
      );
    }

    for (const row of data.runs) {
      sql.run(
        'INSERT INTO task_runs (task_id, ended_sequence) VALUES (?, ?)',
        row.task_id,
        row.ended_sequence,
      );
    }

    for (const row of data.messages) {
      sql.run(
        'INSERT INTO task_messages (to_task, sent_sequence) VALUES (?, ?)',
        row.to_task,
        row.sent_sequence,
      );
    }

    for (const row of data.waits) {
      sql.run(
        'INSERT INTO task_waits (task_id, wait_state) VALUES (?, ?)',
        row.task_id,
        row.wait_state,
      );
    }

    for (const row of data.timers) {
      sql.run(
        'INSERT INTO timers (task_id, fired_sequence, withdrawn_sequence) VALUES (?, ?, ?)',
        row.task_id,
        row.fired_sequence,
        row.withdrawn_sequence,
      );
    }

    for (const row of data.versions) {
      sql.run(
        'INSERT INTO task_definition_versions VALUES (?, ?, ?, ?)',
        row.definition_hash,
        row.definition_id,
        row.form,
        row.files,
      );
    }

    for (const row of data.triggers) {
      sql.run(
        'INSERT INTO trigger_definitions VALUES (?, ?, ?, ?, ?, ?)',
        row.definition_id,
        row.definition_hash,
        'task',
        row.trigger,
        row.after,
        row.hold_slot,
      );
    }

    for (const definitionID of data.firedDefinitionIDs) {
      sql.run(
        'INSERT INTO trigger_keys VALUES (?)',
        `schedule\n${definitionID}|2026-01-01T00:00:00.000Z`,
      );
    }
  });

  return {
    head: { recordedAtMs: headAtMs },
    all: (text, ...params) => store.transaction((sql) => sql.all(text, ...params)),
    get: (text, ...params) => store.transaction((sql) => sql.get(text, ...params)),
    openSealed: () => Promise.resolve({ kind: 'missing' }),
  };
}
