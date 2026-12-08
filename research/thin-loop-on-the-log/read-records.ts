import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { LogRecord } from './log-store.ts';

// Reads the transcript straight from the database file, with no writer, after the host has
// stopped. Only the scripts that check a row read this way.
export function readRecords(folder: string): LogRecord[] {
  const path = join(folder, 'nixie.db');

  if (!existsSync(path)) {
    return [];
  }

  const db = new Database(path, { readonly: true });
  const rows = db.query('SELECT * FROM spike_log ORDER BY seq').all() as {
    seq: number;
    kind: string;
    key: string | null;
    body: string;
    at_ms: number;
  }[];
  db.close();

  return rows.map((row) => ({
    seq: row.seq,
    kind: row.kind,
    key: row.key,
    body: JSON.parse(row.body),
    atMs: row.at_ms,
  }));
}
