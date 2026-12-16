import type { Projection } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ImportRecord, ImportResult } from '@heynixie/events/import';
import type { Schema } from '@heynixie/storage';
import { startEventLog } from './start-event-log.ts';
import type { StartedEventLog } from './start-event-log.ts';

export interface ImportTarget extends StartedEventLog {
  readonly rootKey: Uint8Array;
  readonly importBatch: (records: readonly ImportRecord[]) => ImportResult;
}

// A freshly staged store with its key ring bound, as an offline importer writes into it. Each batch
// runs in one transaction.
export function openImportTarget(
  projections: readonly Projection[],
  schemas: readonly Schema[],
): ImportTarget {
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const started = startEventLog({ rootKey, projections, schemas, bound: true });

  return {
    ...started,
    rootKey,
    importBatch: (records) =>
      started.store.transaction((sql) => importEvents(sql, started.log, records)),
  };
}
