import type { ErasureStart } from '@heynixie/log/erasure';
import { ErasureRefusedError } from '@heynixie/log/erasure';
import type { WriteTransaction } from '@heynixie/log/records';
import { readWrappers } from '../lock/read-wrappers';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { readEntryByID } from '../store/read-entry-by-id';
import type { VaultTables } from '../types';
import { vaultEntryErasureKind } from './vault-entry-erasure-kind';

export interface VaultErasureRequest {
  // an entry's short ID or its UUID
  readonly entry: string;
}

// The start transaction of a forget. It refuses an entry that is unknown or already forgotten, and
// captures every key of the entry, the entry key sealed to the lock public key included. The
// projection marks the entry forgotten and stops naming that key in the start record's transaction.
export async function startVaultErasure(
  tx: WriteTransaction,
  request: VaultErasureRequest,
): Promise<ErasureStart> {
  const byAccount = await readEntryByAccount(tx, request.entry);

  const byID = byAccount === undefined ? await readEntryByID(tx, request.entry) : undefined;
  const row = byAccount ?? byID;

  if (row === undefined || row.state === 'forgotten') {
    throw new ErasureRefusedError('not_found');
  }

  const wrappers = await readWrappers(tx, row.entry_id);

  await tx
    .$extendTables<VaultTables>()
    .deleteFrom('locked_wrappers')
    .where('entry_id', '=', row.entry_id)
    .execute();

  return {
    target: { kind: vaultEntryErasureKind, targetID: row.entry_id, version: null },
    shortID: row.account,
    capture: {
      keys: {
        ids: [
          row.label_key_id,
          row.secret_key_id,
          ...wrappers.map((wrapper) => wrapper.key_id),
          ...(row.entry_key_id === null ? [] : [row.entry_key_id]),
        ],
      },
      cleanupKeys: [],
      sandboxCallIDs: [],
      purges: [],
      sessionCause: { sessions: 'none' },
      turnInputs: { threads: 'none', cleaned: false, floor: null },
    },
  };
}
