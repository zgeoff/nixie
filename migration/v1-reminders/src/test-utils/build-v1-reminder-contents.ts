import type { V1TestSourceContents } from '@heynixie/v1-import/test-utils';
import { buildV1Record } from '@heynixie/v1-import/test-utils';
import type { V1ReminderSource } from '../types.ts';

const v1Tables = [
  `CREATE TABLE reminders (reminder_id TEXT PRIMARY KEY, short_id TEXT, reminder_hash TEXT, trigger TEXT,
    state TEXT, origin TEXT, set_sequence INTEGER, fired_at INTEGER, updated_sequence INTEGER)`,
  'CREATE TABLE reminder_versions (reminder_hash TEXT PRIMARY KEY, name TEXT, note TEXT, trigger TEXT)',

  // The reminders and tasks importers share these two tables, so each seed creates them only once,
  // with the columns either importer reads.
  `CREATE TABLE IF NOT EXISTS trigger_definitions (definition_id TEXT PRIMARY KEY, source_id TEXT,
    definition_hash TEXT, target TEXT, trigger TEXT, after INTEGER, hold_slot INTEGER, hold_until INTEGER)`,
  'CREATE TABLE IF NOT EXISTS trigger_keys (source_key TEXT PRIMARY KEY, sequence INTEGER)',
  'CREATE TABLE reminder_moves (definition_id TEXT PRIMARY KEY)',
  'CREATE TABLE trigger_sources (source_id TEXT PRIMARY KEY)',
];

const reminderColumns = [
  'reminder_id',
  'short_id',
  'reminder_hash',
  'trigger',
  'state',
  'origin',
  'set_sequence',
  'fired_at',
  'updated_sequence',
];

const definitionColumns = [
  'definition_id',
  'source_id',
  'definition_hash',
  'target',
  'trigger',
  'after',
  'hold_slot',
  'hold_until',
];

// The records and the reminder tables of plain v1 reminder data, as a synthetic v1 source holds
// them. Only the tables and columns the reminder importer reads are created, and each insert names
// its columns, so another feature's seed can share a source.
export function buildV1ReminderContents(data: V1ReminderSource): V1TestSourceContents {
  const rows = [
    ...data.reminders.map((row) =>
      buildInsert('reminders', reminderColumns, [
        row.reminder_id,
        row.short_id,
        row.reminder_hash,
        row.trigger,
        row.state,
        row.origin,
        row.set_sequence,
        row.fired_at,
        row.updated_sequence,
      ]),
    ),
    ...data.versions.map((row) =>
      buildInsert(
        'reminder_versions',
        ['reminder_hash', 'name', 'note', 'trigger'],
        [row.reminder_hash, row.name, row.note, row.trigger],
      ),
    ),
    ...data.definitions.map((row) =>
      buildInsert('trigger_definitions', definitionColumns, [
        row.definition_id,
        row.source_id,
        row.definition_hash,
        row.target,
        row.trigger,
        row.after,
        row.hold_slot,
        row.hold_until,
      ]),
    ),
    ...data.sourceKeys.map((row) =>
      buildInsert('trigger_keys', ['source_key', 'sequence'], [row.source_key, row.sequence]),
    ),
    ...Array.from({ length: data.movesCount }, (_, move) =>
      buildInsert('reminder_moves', ['definition_id'], [`definition-${move}`]),
    ),
    ...Array.from({ length: data.sourcesCount }, (_, cursor) =>
      buildInsert('trigger_sources', ['source_id'], [`source-${cursor}`]),
    ),
  ];

  return {
    records: data.records.map((record) =>
      buildV1Record({
        sequence: record.sequence,
        recordedAtMs: record.recorded_at,
        kind: record.kind,
        thread: null,
        contentSource: record.content_source,
        payload: record.payload,
      }),
    ),
    extraSQL: [...v1Tables, ...rows],
    headAtMs: data.headAtMs,
  };
}

function buildInsert(
  table: string,
  columns: readonly string[],
  values: readonly (string | number | null)[],
): string {
  return `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${values.map((value) => buildLiteral(value)).join(', ')})`;
}

function buildLiteral(value: string | number | null): string {
  if (value === null) {
    return 'NULL';
  }

  return typeof value === 'number' ? String(value) : `'${value.replaceAll("'", "''")}'`;
}
