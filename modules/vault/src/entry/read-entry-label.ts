import type { Log } from '@heynixie/log/records';
import { readSealedValue } from '../seal/read-sealed-value';
import { readEntryByAccount } from '../store/read-entry-by-account';

// The label of an entry, opened from the key store, or null for a forgotten entry
export async function readEntryLabel(
  log: Pick<Log, 'writer' | 'deploymentKey'>,
  account: string,
): Promise<string | null> {
  const row = await readEntryByAccount(log.writer.db, account);

  if (row === undefined || row.state === 'forgotten') {
    return null;
  }

  return readSealedValue(log, row.label_key_id, 'label');
}
