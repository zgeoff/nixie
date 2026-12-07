import type { EntryChallenge } from '@heynixie/api';
import { withWriteTransaction } from '@heynixie/log/records';
import { readSealedValue } from '../seal/read-sealed-value';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';
import { readLiveLockCopies } from './read-live-lock-copies';
import { readPRFSalt } from './read-prf-salt';
import { readVaultLock } from './read-vault-lock';

// What a challenge on an entry returns. An entry sealed to the lock public key gets the vault salt,
// the lock copies and the sealed entry key. Only the lock private key opens that key, so the server
// sends it before the tap. Any other entry gets its own salt and nothing of the lock key pair.
export async function readEntryChallenge(
  context: VaultContext,
  account: string,
): Promise<EntryChallenge> {
  const sealed = await readSealedChallenge(context, account);

  return sealed ?? { prfSalt: await readPRFSalt(context, account), lock: null };
}

// An unlock, a forget or a replaced copy removes a key store row only after the transaction that
// stops naming it, so the values are read while the write transaction is held, as one state of the
// vault. Null for an entry that is not sealed to the lock public key.
function readSealedChallenge(
  context: VaultContext,
  account: string,
): Promise<EntryChallenge | null> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    const entry = await readEntryByAccount(tx, account);

    if (entry === undefined || entry.state === 'forgotten' || entry.entry_key_id === null) {
      return null;
    }

    const lock = await readVaultLock(tx);
    const entryKey = await readSealedValue(context.log, entry.entry_key_id, 'entry_key');

    if (lock === null || lock.publicKey === null || entryKey === null) {
      return null;
    }

    const copies: { credentialID: string; wrapped: string }[] = [];

    for (const copy of await readLiveLockCopies(tx)) {
      const wrapped = await readSealedValue(context.log, copy.key_id, 'lock_copy');

      if (wrapped !== null) {
        copies.push({ credentialID: copy.credential_id, wrapped });
      }
    }

    return { prfSalt: lock.salt, lock: { publicKey: lock.publicKey, copies, entryKey } };
  });
}
