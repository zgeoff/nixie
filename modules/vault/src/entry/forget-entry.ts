import type { ErasureHandle } from '@heynixie/log/erasure';
import { ErasureRefusedError, readErasureFinishedSequence } from '@heynixie/log/erasure';
import type { WriteGuard } from '@heynixie/log/records';
import { queueCommitHook } from '@heynixie/log/records';
import type { VaultErasureRequest } from '../erasure/start-vault-erasure';
import { vaultEntryErasureKind } from '../erasure/vault-entry-erasure-kind';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';

export interface EntryForgetRequest {
  readonly account: string;
  readonly guard: WriteGuard;

  // whether the call brought a fresh passkey tap bound to a forget of this entry
  readonly hasEntryTap: boolean;

  // runs once the transaction that starts the forget has committed, and never for a refused forget
  readonly onStarted: (entryID: string) => void;
}

export type EntryForgetResult =
  | { readonly kind: 'forgotten'; readonly erasure: 'pending' | 'done' }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'refused' }

  // the entry is locked, and the call brought no tap bound to it
  | { readonly kind: 'tap_required' }
  | { readonly kind: 'unavailable' };

// Forgets an entry through the erasure runner and runs the forget to its end. A step that fails
// leaves the forget open for the runner's catch-up, and the result says it is pending. The guard
// and the check of the entry's lock run in the start transaction.
export async function forgetEntry(
  context: VaultContext,
  handle: ErasureHandle<VaultErasureRequest> | null,
  request: EntryForgetRequest,
): Promise<EntryForgetResult> {
  if (handle === null) {
    return { kind: 'unavailable' };
  }

  const row = await readEntryByAccount(context.log.writer.db, request.account);

  if (row === undefined || row.state === 'forgotten') {
    return { kind: 'not_found' };
  }

  const start = { isTapMissing: false };

  const begun = await handle.begin(
    { entry: row.entry_id },
    {
      by: 'user',
      writeInTransaction: async (tx) => {
        if (!(await request.guard(tx))) {
          throw new ErasureRefusedError('stale');
        }

        const entry = await readEntryByAccount(tx, request.account);

        if (entry?.is_locked === 1 && !request.hasEntryTap) {
          start.isTapMissing = true;
          throw new ErasureRefusedError('stale');
        }

        queueCommitHook(tx, () => {
          request.onStarted(row.entry_id);
        });
      },
    },
  );

  if (begun.status === 'refused') {
    if (start.isTapMissing) {
      return { kind: 'tap_required' };
    }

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
