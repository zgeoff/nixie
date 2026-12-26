// One row of v1's coding sessions with its task, with the defaults of a started session at work.
interface V1CodingSeed {
  readonly taskID: string;
  readonly sessionID: string;
  readonly origin?: string;
  readonly taskState?: string;
  readonly fromCursor?: string;
  readonly unboundAtMs?: number;
  readonly readCursor?: number;

  // whether v1's stop reached the service
  readonly wasStopped?: boolean;
}

export interface V1CodingContents {
  readonly sessions: readonly V1CodingSeed[];

  // the short ID of each session that v1 listed, by the session's own ID
  readonly shortIDs?: Readonly<Record<string, string>>;

  // the place v1 read the service's trail up to
  readonly cursor?: string;
  readonly startCursors?: readonly string[];
}

// The statements that build v1's three coding tables and what the import reads beside them, and fill
// them. Every session is in the one service named yard.
export function buildV1CodingSQL(contents: V1CodingContents): readonly string[] {
  return [
    `CREATE TABLE tasks (task_id TEXT PRIMARY KEY, state TEXT NOT NULL,
      read_cursor INTEGER NOT NULL) STRICT`,
    `CREATE TABLE actions (action_id TEXT PRIMARY KEY, task_id TEXT NOT NULL, tool TEXT NOT NULL,
      status TEXT NOT NULL) STRICT`,
    `CREATE TABLE trigger_sources (source_id TEXT PRIMARY KEY, cursor TEXT,
      updated_sequence INTEGER NOT NULL) STRICT`,
    `CREATE TABLE coding_sessions (task_id TEXT PRIMARY KEY, adapter TEXT NOT NULL,
      session_id TEXT NOT NULL, origin TEXT NOT NULL, state TEXT NOT NULL, wake TEXT NOT NULL,
      hop INTEGER NOT NULL, from_cursor TEXT NOT NULL, last_event_at INTEGER, unbound_at INTEGER,
      updated_sequence INTEGER NOT NULL, held_answers TEXT NOT NULL) STRICT`,
    `CREATE TABLE coding_session_ids (short_id TEXT PRIMARY KEY, adapter TEXT NOT NULL,
      session_id TEXT NOT NULL, named_sequence INTEGER NOT NULL, UNIQUE (adapter, session_id))
      STRICT`,
    `CREATE TABLE coding_start_cursors (adapter TEXT NOT NULL, idempotency_key TEXT NOT NULL,
      cursor TEXT NOT NULL, written_at INTEGER NOT NULL, PRIMARY KEY (adapter, idempotency_key))
      STRICT`,
    ...contents.sessions.flatMap((session) => [
      buildInsert('tasks', [
        session.taskID,
        session.taskState ?? 'waiting',
        session.readCursor ?? 1000,
      ]),
      buildInsert('coding_sessions', [
        session.taskID,
        'yard',
        session.sessionID,
        session.origin ?? 'started',
        'running',
        '[]',
        0,
        session.fromCursor ?? '0',
        null,
        session.unboundAtMs ?? null,
        1,
        '[]',
      ]),
      ...(session.wasStopped === true
        ? [
            buildInsert('actions', [
              `stop-${session.taskID}`,
              session.taskID,
              'coding.stop',
              'done',
            ]),
          ]
        : []),
    ]),
    ...Object.entries(contents.shortIDs ?? {}).map(([sessionID, shortID]) =>
      buildInsert('coding_session_ids', [shortID, 'yard', sessionID, 1]),
    ),
    ...(contents.cursor === undefined
      ? []
      : [buildInsert('trigger_sources', ['coding:yard', JSON.stringify(contents.cursor), 1])]),
    ...(contents.startCursors ?? []).map((cursor, index) =>
      buildInsert('coding_start_cursors', ['yard', `key-${String(index)}`, cursor, 1]),
    ),
  ];
}

function buildInsert(table: string, values: readonly (string | number | null)[]): string {
  return `INSERT INTO ${table} VALUES (${values.map((value) => renderValue(value)).join(', ')})`;
}

function renderValue(value: string | number | null): string {
  if (value === null) {
    return 'NULL';
  }

  return typeof value === 'number' ? String(value) : `'${value.replaceAll("'", "''")}'`;
}
