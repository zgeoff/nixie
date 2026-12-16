import { onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { EventLog, Projection } from '@heynixie/events';
import { migrate } from '@heynixie/storage';
import type { Schema, Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';

export interface EventLogStart {
  readonly rootKey: Uint8Array;
  readonly projections: readonly Projection[];
  readonly schemas: readonly Schema[];
  readonly bound: boolean;
}

export interface StartedEventLog {
  readonly store: Store;
  readonly path: string;
  readonly log: EventLog;
  readonly reopen: () => Store;
}

// Opens the log on a SQLite file in the test's own temp folder, with the log's schema and the given
// ones migrated as a host migrates them, and binds the key ring when asked, as install does. Closes and deletes itself after the test.
export function startEventLog(start: EventLogStart): StartedEventLog {
  const folder = mkdtempSync(join(tmpdir(), 'events-testbed-'));
  const path = join(folder, 'store.db');
  const opened: Store[] = [];

  onTestFinished(() => {
    for (const store of opened) {
      store.close();
    }

    rmSync(folder, { recursive: true, force: true });
  });

  const reopen = (): Store => {
    const result = openSqliteStore(path);

    if (result.kind !== 'opened') {
      throw new Error(`the testbed store did not open: ${result.kind}`);
    }

    opened.push(result.store);

    return result.store;
  };

  const log = openEventLog({
    keyRing: openLocalKeyRing(start.rootKey),
    projections: start.projections,
  });

  const store = reopen();
  const migrated = migrate(store, [log.schema, ...start.schemas], 0);

  if (migrated.kind !== 'migrated') {
    throw new Error(`the testbed schemas did not migrate: ${migrated.detail}`);
  }

  if (start.bound) {
    store.transaction((sql) => log.bindKeyRing(sql));
  }

  return { store, path, log, reopen };
}
