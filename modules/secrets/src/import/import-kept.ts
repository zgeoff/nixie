import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { WriteTransaction } from '@heynixie/storage';
import { buildKeptRecords } from './build-kept-records.ts';
import type { KeptImport } from './types.ts';

interface KeptRefs {
  // One for each secret, in the order given.
  readonly refs: readonly string[];
}

// Keeps every secret of an earlier nixie in a new installation, or none. Only the import from v1
// calls it, in a write of its own before the install finishes.
export async function importKept(
  tx: WriteTransaction,
  log: EventLog,
  given: KeptImport,
): Promise<KeptRefs> {
  const built = buildKeptRecords(given);

  const result = await importEvents(tx, log, built.records);

  if (result.kind === 'refused') {
    throw new Error(`no secret was brought in: ${result.detail}`);
  }

  return { refs: built.refs };
}
