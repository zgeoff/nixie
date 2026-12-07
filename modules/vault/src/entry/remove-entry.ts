import type { ErasureHandle } from '@heynixie/log/erasure';
import type { VaultErasureRequest } from '../erasure/start-vault-erasure';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';

// Removes an entry that nixie made and no site ever saw, through the same erasure as a forget, so
// the sealed label and secret go with it. It reports whether the entry is gone. It leaves a locked
// entry in place, because only a tap bound to a locked entry forgets it.
export async function removeEntry(
  context: VaultContext,
  handle: ErasureHandle<VaultErasureRequest> | null,
  account: string,
): Promise<boolean> {
  const row = await readEntryByAccount(context.log.writer.db, account);

  const isRemovable = row !== undefined && row.state !== 'forgotten' && row.is_locked === 0;

  if (handle === null || !isRemovable) {
    return false;
  }

  const begun = await handle.begin({ entry: row.entry_id }, { by: 'system' });

  if (begun.status === 'refused') {
    return false;
  }

  await handle.finish(row.entry_id).catch(() => null);

  return true;
}
