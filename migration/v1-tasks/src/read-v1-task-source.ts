import type { V1Source } from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { parseJson } from './definition/parse-json';
import type { V1TaskSource } from './types';

// Reads every v1 row the tasks importer accounts for, and the task rows of the trigger and fire-key
// tables the reminders importer claims.
export function readV1TaskSource(source: V1Source): V1TaskSource {
  return {
    connections: readConnections(source),
    tasks: source
      .all(
        `SELECT task_id, is_conversation, state, definition_id, definition_hash, created_sequence,
          read_cursor, started_by FROM tasks ORDER BY created_sequence`,
      )
      .map((row) => ({
        task_id: readText(row, 'task_id'),
        is_conversation: readInteger(row, 'is_conversation'),
        state: readText(row, 'state'),
        definition_id: readOptionalText(row, 'definition_id'),
        definition_hash: readOptionalText(row, 'definition_hash'),
        created_sequence: readInteger(row, 'created_sequence'),
        read_cursor: readInteger(row, 'read_cursor'),
        started_by: readOptionalText(row, 'started_by'),
      })),
    startedTasks: source
      .all(
        `SELECT tasks.task_id, created.payload, (SELECT marked.payload FROM records AS marked
            WHERE marked.thread = tasks.task_id AND marked.kind = 'task.mark_set'
            ORDER BY marked.sequence DESC LIMIT 1) AS mark
          FROM tasks JOIN records AS created ON created.sequence = tasks.created_sequence
          WHERE tasks.started_by IS NOT NULL AND created.kind = 'task.created'
          ORDER BY tasks.created_sequence`,
      )
      .map((row) => {
        const created = parseJson(readText(row, 'payload'));
        const mark = parseJson(readOptionalText(row, 'mark') ?? 'null') ?? created;
        const options: unknown = isRecord(created) ? created['options'] : null;

        return {
          task_id: readText(row, 'task_id'),
          options: JSON.stringify(options ?? {}),
          is_disposable: isRecord(mark) && mark['disposable'] === true,
        };
      }),
    runs: source.all('SELECT task_id, ended_sequence FROM task_runs').map((row) => ({
      task_id: readText(row, 'task_id'),
      ended_sequence: readOptionalInteger(row, 'ended_sequence'),
    })),
    messages: source.all('SELECT to_task, sent_sequence FROM task_messages').map((row) => ({
      to_task: readText(row, 'to_task'),
      sent_sequence: readInteger(row, 'sent_sequence'),
    })),
    waits: source.all('SELECT task_id, wait_state FROM task_waits').map((row) => ({
      task_id: readText(row, 'task_id'),
      wait_state: readText(row, 'wait_state'),
    })),
    timers: source
      .all('SELECT task_id, fired_sequence, withdrawn_sequence FROM timers')
      .map((row) => ({
        task_id: readText(row, 'task_id'),
        fired_sequence: readOptionalInteger(row, 'fired_sequence'),
        withdrawn_sequence: readOptionalInteger(row, 'withdrawn_sequence'),
      })),
    versions: source
      .all(
        'SELECT definition_hash, definition_id, form, files FROM task_definition_versions ORDER BY rowid',
      )
      .map((row) => ({
        definition_hash: readText(row, 'definition_hash'),
        definition_id: readText(row, 'definition_id'),
        form: readText(row, 'form'),
        files: readText(row, 'files'),
      })),
    triggers: source
      .all(
        `SELECT definition_id, definition_hash, trigger, after, hold_slot FROM trigger_definitions
        WHERE target = 'task' ORDER BY definition_id`,
      )
      .map((row) => ({
        definition_id: readText(row, 'definition_id'),
        definition_hash: readOptionalText(row, 'definition_hash'),
        trigger: readText(row, 'trigger'),
        after: readInteger(row, 'after'),
        hold_slot: readOptionalInteger(row, 'hold_slot'),
      })),
    changes: source
      .all(
        `SELECT change_id, definition_id, operation, definition_hash, caller, state
        FROM runtime_task_definitions ORDER BY changed_sequence`,
      )
      .map((row) => ({
        change_id: readText(row, 'change_id'),
        definition_id: readText(row, 'definition_id'),
        operation: readText(row, 'operation'),
        definition_hash: readOptionalText(row, 'definition_hash'),
        caller: readText(row, 'caller'),
        state: readText(row, 'state'),
      })),
    codingTasks: readCodingTasks(source),
    keyDefinitionIDs: source
      .all('SELECT source_key FROM trigger_keys')
      .map((row) => readText(row, 'source_key'))
      .map((key) => key.slice(key.indexOf('\n') + 1, key.lastIndexOf('|'))),
    headAtMs: source.head.recordedAtMs,
    folderTasks: readFolderTasks(source),
  };
}

// A v1 from before it connected to accounts has no table of them. nixie takes only the accounts of Google,
// and none that you forgot or never finished signing in to.
function readConnections(source: V1Source): V1TaskSource['connections'] {
  return readHasTable(source, 'connections')
    ? source
        .all(
          `SELECT short_id, connection_id, connector_id = 'google' AND status <> 'forgotten'
              AND binding = 'enabled' AND token_fingerprint IS NOT NULL
              AND turned_off_at IS NULL AS is_on
            FROM connections`,
        )
        .map((row) => ({
          short_id: readText(row, 'short_id'),
          connection_id: readText(row, 'connection_id'),
          is_on: readInteger(row, 'is_on') === 1,
        }))
    : [];
}

function readHasTable(source: V1Source, name: 'connections' | 'coding_sessions'): boolean {
  const tables = source.all("SELECT name FROM sqlite_master WHERE type = 'table'");

  return tables.some((row) => isRecord(row) && row['name'] === name);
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

function readOptionalText(row: unknown, column: string): string | null {
  return readValue(row, column) === null ? null : readText(row, column);
}

function readOptionalInteger(row: unknown, column: string): number | null {
  return readValue(row, column) === null ? null : readInteger(row, column);
}

// A v1 from before coding sessions has no table of them.
function readCodingTasks(source: V1Source): V1TaskSource['codingTasks'] {
  return readHasTable(source, 'coding_sessions')
    ? source.all('SELECT task_id, unbound_at FROM coding_sessions').map((row) => ({
        task_id: readText(row, 'task_id'),
        is_open: readOptionalInteger(row, 'unbound_at') === null,
      }))
    : [];
}

// What v1 recorded as it last read its definitions folder. A record from before it listed the tasks says
// nothing of them.
function readFolderTasks(source: V1Source): V1TaskSource['folderTasks'] {
  const [row] = source.all(
    "SELECT payload FROM records WHERE kind = 'definitions_seeded' ORDER BY sequence DESC LIMIT 1",
  );

  const payload = row === undefined ? null : parseJson(readText(row, 'payload'));
  const listed: unknown = isRecord(payload) ? payload['repoTasks'] : undefined;

  return Array.isArray(listed)
    ? listed.map((task: unknown) => ({
        definition_id: readText(task, 'id'),
        definition_hash: readText(task, 'hash'),
      }))
    : null;
}
