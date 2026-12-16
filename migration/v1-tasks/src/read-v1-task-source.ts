import type { V1Source } from '@heynixie/v1-import/extension';
import type { RuleHistoryTable, V1RuleSource, V1TaskSource } from './types';

// Reads every v1 row the tasks importer accounts for, and the task rows of the trigger and fire-key
// tables the reminders importer claims.
export function readV1TaskSource(source: V1Source): V1TaskSource {
  return {
    tasks: source
      .all(
        `SELECT task_id, is_conversation, state, definition_id, created_sequence, read_cursor
        FROM tasks ORDER BY created_sequence`,
      )
      .map((row) => ({
        task_id: readText(row, 'task_id'),
        is_conversation: readInteger(row, 'is_conversation'),
        state: readText(row, 'state'),
        definition_id: readOptionalText(row, 'definition_id'),
        created_sequence: readInteger(row, 'created_sequence'),
        read_cursor: readInteger(row, 'read_cursor'),
      })),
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
      .all('SELECT definition_hash, definition_id, form, files FROM task_definition_versions')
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
    rules: readV1RuleSource(source),
    firedDefinitionIDs: new Set(
      source
        .all('SELECT source_key FROM trigger_keys')
        .map((row) => readText(row, 'source_key'))
        .map((key) => key.slice(key.indexOf('\n') + 1, key.lastIndexOf('|'))),
    ),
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

function readOptionalText(row: unknown, column: string): string | null {
  return readValue(row, column) === null ? null : readText(row, column);
}

function readOptionalInteger(row: unknown, column: string): number | null {
  return readValue(row, column) === null ? null : readInteger(row, column);
}

function readV1RuleSource(source: V1Source): V1RuleSource {
  return {
    rules: source
      .all('SELECT rule_id, rule_hash, origin FROM rules ORDER BY rule_id')
      .map((row) => ({
        rule_id: readText(row, 'rule_id'),
        rule_hash: readOptionalText(row, 'rule_hash'),
        origin: readText(row, 'origin'),
      })),
    changes: source
      .all(
        `SELECT change_id, rule_id, rule_hash, state, changed_by, reason, changed_at
        FROM runtime_rules ORDER BY changed_at, change_id`,
      )
      .map((row) => ({
        change_id: readText(row, 'change_id'),
        rule_id: readText(row, 'rule_id'),
        rule_hash: readOptionalText(row, 'rule_hash'),
        state: readText(row, 'state'),
        changed_by: readText(row, 'changed_by'),
        reason: readText(row, 'reason'),
        changed_at: readInteger(row, 'changed_at'),
      })),
    versions: source.all('SELECT rule_hash, rule FROM rule_versions').map((row) => ({
      rule_hash: readText(row, 'rule_hash'),
      rule: readText(row, 'rule'),
    })),
    folderRules: source.all('SELECT rule_id, path FROM definition_rules').map((row) => ({
      rule_id: readText(row, 'rule_id'),
      path: readText(row, 'path'),
    })),
    historyRows: {
      rule_revisions: readRowCount(source, 'rule_revisions'),
      snapshot_rules: readRowCount(source, 'snapshot_rules'),
      seeded_rules: readRowCount(source, 'seeded_rules'),
      rule_fires: readRowCount(source, 'rule_fires'),
    },
  };
}

function readRowCount(source: V1Source, table: RuleHistoryTable): number {
  return readInteger(source.get(`SELECT count(*) AS count FROM ${table}`), 'count');
}
