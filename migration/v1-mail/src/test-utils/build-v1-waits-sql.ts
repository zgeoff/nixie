export interface V1WaitSeed {
  readonly ruleID: string;
  readonly mailbox: string;

  // null while the wait is open
  readonly endedAtMs: number | null;
}

// The statements that build v1's tables of its waits, as its migrations do, and fill them. Each wait
// woke somebody once, and holds one arrival for later.
export function buildV1WaitsSQL(waits: readonly V1WaitSeed[]): readonly string[] {
  return [
    `CREATE TABLE wake_rules (rule_id TEXT PRIMARY KEY, short_id TEXT NOT NULL UNIQUE,
      mailbox TEXT NOT NULL, match TEXT NOT NULL, target_kind TEXT NOT NULL,
      target_task_id TEXT NOT NULL, set_by TEXT NOT NULL, expires_at INTEGER,
      window_ms INTEGER NOT NULL, origin TEXT NOT NULL, created_at INTEGER NOT NULL,
      ended_at INTEGER, end_reason TEXT, updated_sequence INTEGER NOT NULL) STRICT`,
    `CREATE TABLE wake_rule_windows (rule_id TEXT PRIMARY KEY, last_wake_at INTEGER NOT NULL,
      updated_sequence INTEGER NOT NULL) STRICT`,
    `CREATE TABLE wake_held (held_key TEXT PRIMARY KEY, rule_id TEXT NOT NULL,
      target_task_id TEXT NOT NULL, arrived_seq INTEGER NOT NULL) STRICT`,
    'CREATE TABLE wake_arrival_cleanup (arrived_seq INTEGER PRIMARY KEY) STRICT',
    ...waits.flatMap((wait) => [
      `INSERT INTO wake_rules VALUES ('${wait.ruleID}', 'w-${wait.ruleID}', '${wait.mailbox}', '{}',
        'conversation', 'conversation', 'assistant', NULL, 900000, 'tool', 1000,
        ${wait.endedAtMs === null ? 'NULL, NULL' : `${String(wait.endedAtMs)}, 'expired'`}, 1)`,
      `INSERT INTO wake_rule_windows VALUES ('${wait.ruleID}', 2000, 1)`,
      `INSERT INTO wake_held VALUES ('held-${wait.ruleID}', '${wait.ruleID}', 'conversation', 2)`,
    ]),
  ];
}
