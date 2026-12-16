import { Database } from 'bun:sqlite';
import type { V1Database } from './types.ts';

// The one file in this package that may open SQLite. It opens v1 database bytes in memory,
// read-only, so no read can change the stopped source and nothing is left on disk.
export function openV1Database(bytes: Uint8Array): V1Database {
  const database = Database.deserialize(withRollbackHeader(bytes), {
    readonly: true,
    strict: true,
  });

  return {
    all: (text, ...params) => database.query(text).all(...params),
    get: (text, ...params) => database.query(text).get(...params) ?? undefined,
    close: () => {
      database.close();
    },
  };
}

// SQLite cannot open a write-ahead-log database from memory, so the in-memory copy's header says
// rollback mode instead (bytes 18 and 19). The import refuses a source with a non-empty log first.
function withRollbackHeader(bytes: Uint8Array): Uint8Array {
  const copy = new Uint8Array(bytes);

  if (copy.length > 19 && copy[18] === 2 && copy[19] === 2) {
    copy[18] = 1;
    copy[19] = 1;
  }

  return copy;
}
