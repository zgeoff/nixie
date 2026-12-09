import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { type StoredAction, toAction, toRecord } from './open-log-store.ts';
import type { LogRecord } from './types.ts';

// Reads the log and the action queue straight from the database file, with no writer, after the
// host has stopped. Only the scripts that check a row read this way.
export function readRecords(folder: string): { records: LogRecord[]; actions: StoredAction[] } {
  const path = join(folder, 'nixie.db');

  if (!existsSync(path)) {
    return { records: [], actions: [] };
  }

  const db = new Database(path, { readonly: true });
  const records = (db.query('SELECT * FROM spike_log ORDER BY seq').all() as Record<string, unknown>[]).map((row) =>
    toRecord(row),
  );
  const actions = (db.query('SELECT * FROM spike_actions ORDER BY id').all() as Record<string, unknown>[]).map((row) =>
    toAction(row),
  );
  db.close();

  return { records, actions };
}
