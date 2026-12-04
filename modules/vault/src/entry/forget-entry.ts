import type { ErasureHandle } from '@heynixie/log/erasure';
import { readErasureFinishedSequence } from '@heynixie/log/erasure';
import type { VaultErasureRequest } from '../erasure/start-vault-erasure';
import { vaultEntryErasureKind } from '../erasure/vault-entry-erasure-kind';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';

export type EntryForgetResult =
  | { readonly kind: 'forgotten'; readonly erasure: 'pending' | 'done' }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'unavailable' };

// Forgets an entry through the erasure runner and runs the forget to its end. A step that fails
// leaves the forget open for the runner's catch-up, and the result says it is pending. The entry
// stays listed as forgotten, with no label and no secret.
export async function forgetEntry(
  context: VaultContext,
  handle: ErasureHandle<VaultErasureRequest> | null,
  account: string,
): Promise<EntryForgetResult> {
  if (handle === null) {
    return { kind: 'unavailable' };
  }

  const row = await readEntryByAccount(context.log.writer.db, account);

  if (row === undefined || row.state === 'forgotten') {
    return { kind: 'not_found' };
  }

  const begun = await handle.begin({ entry: row.entry_id }, { by: 'user' });

  if (begun.status === 'refused') {
    return { kind: 'not_found' };
  }

  await handle.finish(row.entry_id).catch(() => null);

  const finished = await readErasureFinishedSequence(
    context.log,
    vaultEntryErasureKind,
    row.entry_id,
  );

  return { kind: 'forgotten', erasure: finished === null ? 'pending' : 'done' };
}
