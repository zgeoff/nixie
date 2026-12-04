import type { ErasureHandle } from '@heynixie/log/erasure';
import { ErasureRefusedError, readErasureFinishedSequence } from '@heynixie/log/erasure';
import type { WriteGuard } from '@heynixie/log/records';
import type { VaultErasureRequest } from '../erasure/start-vault-erasure';
import { vaultEntryErasureKind } from '../erasure/vault-entry-erasure-kind';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';

export type EntryForgetResult =
  | { readonly kind: 'forgotten'; readonly erasure: 'pending' | 'done' }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'unavailable' };

// Forgets an entry through the erasure runner and runs the forget to its end. A step that fails
// leaves the forget open for the runner's catch-up, and the result says it is pending. The guard
// runs in the start transaction, so a device revoked since its passkey check starts nothing.
export async function forgetEntry(
  context: VaultContext,
  handle: ErasureHandle<VaultErasureRequest> | null,
  account: string,
  guard: WriteGuard,
): Promise<EntryForgetResult> {
  if (handle === null) {
    return { kind: 'unavailable' };
  }

  const row = await readEntryByAccount(context.log.writer.db, account);

  if (row === undefined || row.state === 'forgotten') {
    return { kind: 'not_found' };
  }

  const begun = await handle.begin(
    { entry: row.entry_id },
    {
      by: 'user',
      writeInTransaction: async (tx) => {
        if (!(await guard(tx))) {
          throw new ErasureRefusedError('stale');
        }
      },
    },
  );

  if (begun.status === 'refused') {
    return { kind: begun.reason === 'stale' ? 'refused' : 'not_found' };
  }

  await handle.finish(row.entry_id).catch(() => null);

  const finished = await readErasureFinishedSequence(
    context.log,
    vaultEntryErasureKind,
    row.entry_id,
  );

  return { kind: 'forgotten', erasure: finished === null ? 'pending' : 'done' };
}
