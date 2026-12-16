import type { Sql } from './types.ts';

// The revision ledger, storage's only table. Idempotent, so the runner calls it first in every run.
export function createLedger(sql: Sql): void {
  sql.run(`CREATE TABLE IF NOT EXISTS storage_revisions (
    owner TEXT NOT NULL,
    position INTEGER NOT NULL,
    name TEXT NOT NULL,
    checksum TEXT NOT NULL,
    applied_at_ms INTEGER NOT NULL,
    PRIMARY KEY (owner, position))`);
}
