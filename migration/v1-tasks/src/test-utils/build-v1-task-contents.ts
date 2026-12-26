import type { V1TaskSource } from '../types';

export interface V1TaskContents {
  readonly extraSQL: readonly string[];
}

// The two trigger tables are shared with the reminders importer's contents, so each creates them
// only when missing, with the same columns, and every insert names its columns.
const v1Tables = [
  `CREATE TABLE IF NOT EXISTS tasks (task_id TEXT PRIMARY KEY, is_conversation INTEGER, state TEXT,
    definition_id TEXT, definition_hash TEXT, created_sequence INTEGER, read_cursor INTEGER,
    started_by TEXT)`,
  'CREATE TABLE IF NOT EXISTS task_runs (run_id INTEGER PRIMARY KEY, task_id TEXT, ended_sequence INTEGER)',
  `CREATE TABLE IF NOT EXISTS task_messages (message_id INTEGER PRIMARY KEY, to_task TEXT,
    sent_sequence INTEGER)`,
  'CREATE TABLE IF NOT EXISTS task_waits (wait_id INTEGER PRIMARY KEY, task_id TEXT, wait_state TEXT)',
  `CREATE TABLE IF NOT EXISTS timers (timer_id INTEGER PRIMARY KEY, task_id TEXT, fired_sequence INTEGER,
    withdrawn_sequence INTEGER)`,
  `CREATE TABLE IF NOT EXISTS task_definition_versions (definition_hash TEXT PRIMARY KEY,
    definition_id TEXT, form TEXT, files TEXT)`,
  `CREATE TABLE IF NOT EXISTS trigger_definitions (definition_id TEXT PRIMARY KEY, source_id TEXT,
    definition_hash TEXT, target TEXT, trigger TEXT, after INTEGER, hold_slot INTEGER,
    hold_until INTEGER)`,
  'CREATE TABLE IF NOT EXISTS trigger_keys (source_key TEXT PRIMARY KEY, sequence INTEGER)',
  `CREATE TABLE IF NOT EXISTS runtime_task_definitions (change_id TEXT PRIMARY KEY, definition_id TEXT,
    operation TEXT, definition_hash TEXT, caller TEXT, state TEXT, changed_sequence INTEGER)`,
];

type SQLValue = string | number | null;

// The SQL that holds plain v1 task data in a v1 source: the tables and columns the tasks importer
// reads, then one insert per row. Each fired definition gets one schedule fire key.
export function buildV1TaskContents(data: V1TaskSource): V1TaskContents {
  const rows: (readonly [string, readonly SQLValue[]])[] = [
    ...data.connections.map(
      (row) =>
        [
          'connections (short_id, connection_id, connector_id, status, binding, token_fingerprint, turned_off_at)',
          [
            row.short_id,
            row.connection_id,
            'google',
            'active',
            'enabled',
            'fingerprint',
            row.is_on ? null : data.headAtMs,
          ],
        ] as const,
    ),
    ...data.tasks.map(
      (row) =>
        [
          'tasks (task_id, is_conversation, state, definition_id, definition_hash, created_sequence, read_cursor, started_by)',
          [
            row.task_id,
            row.is_conversation,
            row.state,
            row.definition_id,
            row.definition_hash,
            row.created_sequence,
            row.read_cursor,
            row.started_by,
          ],
        ] as const,
    ),

    // v1 starts each task as one that it closes, so one that stays open was marked later.
    ...data.startedTasks.flatMap((row) => {
      const task = data.tasks.find((one) => one.task_id === row.task_id);
      const created = `{"disposable":true,"options":${row.options}}`;

      return [
        [
          'records (sequence, recorded_at, kind, thread, snapshot_hash, payload)',
          [task?.created_sequence ?? 0, 0, 'task.created', row.task_id, 'snapshot', created],
        ] as const,
        ...(row.is_disposable
          ? []
          : [
              [
                'records (recorded_at, kind, thread, snapshot_hash, payload)',
                [0, 'task.mark_set', row.task_id, 'snapshot', '{"disposable":false}'],
              ] as const,
            ]),
      ];
    }),
    ...data.runs.map(
      (row) => ['task_runs (task_id, ended_sequence)', [row.task_id, row.ended_sequence]] as const,
    ),
    ...data.messages.map(
      (row) =>
        ['task_messages (to_task, sent_sequence)', [row.to_task, row.sent_sequence]] as const,
    ),
    ...data.waits.map(
      (row) => ['task_waits (task_id, wait_state)', [row.task_id, row.wait_state]] as const,
    ),
    ...data.timers.map(
      (row) =>
        [
          'timers (task_id, fired_sequence, withdrawn_sequence)',
          [row.task_id, row.fired_sequence, row.withdrawn_sequence],
        ] as const,
    ),
    ...data.versions.map(
      (row) =>
        [
          'task_definition_versions (definition_hash, definition_id, form, files)',
          [row.definition_hash, row.definition_id, row.form, row.files],
        ] as const,
    ),
    ...data.triggers.map(
      (row) =>
        [
          'trigger_definitions (definition_id, source_id, definition_hash, target, trigger, after, hold_slot, hold_until)',
          [
            row.definition_id,
            'schedule',
            row.definition_hash,
            'task',
            row.trigger,
            row.after,
            row.hold_slot,
            null,
          ],
        ] as const,
    ),
    ...data.changes.map(
      (row, index) =>
        [
          'runtime_task_definitions (change_id, definition_id, operation, definition_hash, caller, state, changed_sequence)',
          [
            row.change_id,
            row.definition_id,
            row.operation,
            row.definition_hash,
            row.caller,
            row.state,
            index + 1,
          ],
        ] as const,
    ),
    ...data.codingTasks.map(
      (row) =>
        [
          'coding_sessions (task_id, unbound_at)',
          [row.task_id, row.is_open ? null : data.headAtMs],
        ] as const,
    ),
    ...data.keyDefinitionIDs.map(
      (definitionID, index) =>
        [
          'trigger_keys (source_key, sequence)',
          [`schedule\n${definitionID}|2026-01-01T00:00:00.000Z`, index + 1],
        ] as const,
    ),
    ...(data.folderTasks === null
      ? []
      : [
          [
            'records (recorded_at, kind, snapshot_hash, payload)',
            [0, 'definitions_seeded', 'snapshot', toSeedPayload(data.folderTasks)],
          ] as const,
        ]),
  ];

  const inserts = rows.map(
    ([table, values]) =>
      `INSERT INTO ${table} VALUES (${values.map((value) => toSQLLiteral(value)).join(', ')})`,
  );

  // A v1 from before coding sessions has no table of them, and the coding importer refuses one that
  // has this table alone.
  const codingTables =
    data.codingTasks.length === 0
      ? []
      : ['CREATE TABLE coding_sessions (task_id TEXT PRIMARY KEY, unbound_at INTEGER)'];

  // The Google importer reads more of this table, so a source with none of its rows leaves it out.
  const connectionTables =
    data.connections.length === 0
      ? []
      : [
          `CREATE TABLE connections (short_id TEXT, connection_id TEXT, connector_id TEXT, status TEXT,
            binding TEXT, token_fingerprint TEXT, turned_off_at INTEGER)`,
        ];

  return { extraSQL: [...v1Tables, ...codingTables, ...connectionTables, ...inserts] };
}

function toSeedPayload(tasks: NonNullable<V1TaskSource['folderTasks']>): string {
  return JSON.stringify({
    repoTasks: tasks.map((task) => ({ id: task.definition_id, hash: task.definition_hash })),
  });
}

function toSQLLiteral(value: SQLValue): string {
  if (value === null) {
    return 'NULL';
  }

  return typeof value === 'number' ? String(value) : `'${value.replaceAll("'", "''")}'`;
}
