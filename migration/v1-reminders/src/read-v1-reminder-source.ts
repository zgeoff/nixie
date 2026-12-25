import type { V1Source } from '@heynixie/v1-import/extension';
import type { V1ReminderSource } from './types.ts';

const recordKinds = [
  'reminder.set',
  'reminder.updated',
  'reminder.cancelled',
  'trigger.fired',
  'trigger.skipped',
  'trigger.deferred',
] as const;

// Reads every v1 row the reminder importer accounts for, from the stopped source's private copy.
export function readV1ReminderSource(source: V1Source): V1ReminderSource {
  const placeholders = recordKinds.map(() => '?').join(', ');

  return {
    reminders: source
      .all(
        `SELECT reminder_id, short_id, reminder_hash, trigger, state, origin, set_sequence, fired_at,
        updated_sequence FROM reminders ORDER BY set_sequence`,
      )
      .map((row) => ({
        reminder_id: readText(row, 'reminder_id'),
        short_id: readText(row, 'short_id'),
        reminder_hash: readText(row, 'reminder_hash'),
        trigger: readText(row, 'trigger'),
        state: readText(row, 'state'),
        origin: readText(row, 'origin'),
        set_sequence: readInteger(row, 'set_sequence'),
        fired_at: readOptionalInteger(row, 'fired_at'),
        updated_sequence: readInteger(row, 'updated_sequence'),
      })),
    versions: source
      .all('SELECT reminder_hash, name, note, trigger FROM reminder_versions')
      .map((row) => ({
        reminder_hash: readText(row, 'reminder_hash'),
        name: readText(row, 'name'),
        note: readText(row, 'note'),
        trigger: readText(row, 'trigger'),
      })),
    definitions: source
      .all(
        `SELECT definition_id, source_id, definition_hash, target, trigger, after, hold_slot,
        hold_until
        FROM trigger_definitions ORDER BY definition_id`,
      )
      .map((row) => ({
        definition_id: readText(row, 'definition_id'),
        source_id: readText(row, 'source_id'),
        definition_hash: readOptionalText(row, 'definition_hash'),
        target: readText(row, 'target'),
        trigger: readText(row, 'trigger'),
        after: readInteger(row, 'after'),
        hold_slot: readOptionalInteger(row, 'hold_slot'),
        hold_until: readOptionalInteger(row, 'hold_until'),
      })),
    sourceKeys: source
      .all('SELECT source_key, sequence FROM trigger_keys ORDER BY sequence')
      .map((row) => ({
        source_key: readText(row, 'source_key'),
        sequence: readInteger(row, 'sequence'),
      })),
    records: source
      .all(
        `SELECT sequence, recorded_at, kind, content_source, payload FROM records
        WHERE kind IN (${placeholders}) ORDER BY sequence`,
        ...recordKinds,
      )
      .map((row) => ({
        sequence: readInteger(row, 'sequence'),
        recorded_at: readInteger(row, 'recorded_at'),
        kind: readText(row, 'kind'),
        content_source: readOptionalText(row, 'content_source'),
        payload: readText(row, 'payload'),
      })),
    movesCount: readInteger(source.get('SELECT count(*) AS count FROM reminder_moves'), 'count'),
    sourcesCount: readInteger(source.get('SELECT count(*) AS count FROM trigger_sources'), 'count'),
    headAtMs: source.head.recordedAtMs,
  };
}

function readText(row: unknown, column: string): string {
  const value = readValue(row, column);

  if (typeof value !== 'string') {
    throw new TypeError(`the v1 column ${column} holds ${typeof value}, not text`);
  }

  return value;
}

// The source checks pin the v1 schema, whose strict tables hold these types, so a value of another
// type is a broken source and throws before any write.
function readValue(row: unknown, column: string): unknown {
  if (typeof row !== 'object' || row === null || !(column in row)) {
    throw new TypeError(`a v1 row lacks the column ${column}`);
  }

  return Object.entries(row).find(([key]) => key === column)?.[1];
}

function readInteger(row: unknown, column: string): number {
  const value = readValue(row, column);
  const number = typeof value === 'bigint' ? Number(value) : value;

  if (typeof number !== 'number' || !Number.isSafeInteger(number)) {
    throw new TypeError(`the v1 column ${column} holds ${typeof value}, not a whole number`);
  }

  return number;
}

function readOptionalInteger(row: unknown, column: string): number | null {
  const value = readValue(row, column);

  return value === null ? null : readInteger(row, column);
}

function readOptionalText(row: unknown, column: string): string | null {
  const value = readValue(row, column);

  return value === null ? null : readText(row, column);
}
