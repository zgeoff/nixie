import { findLockPart } from './find-lock-part.ts';
import type { Entries, LockView, LocksReadTx } from './types.ts';

// The key pair with each copy of its private half, or null when there is none. A copy that can't be
// read is left out, as one that opens nothing.
export async function readLockView(
  tx: LocksReadTx,
  entries: Pick<Entries, 'listSealed'>,
): Promise<LockView | null> {
  const pair = await tx.db
    .selectFrom('vault_lock_pair')
    .select(['public_key_digest', 'event_id'])
    .executeTakeFirst();

  const recovery = await tx.db
    .selectFrom('vault_recovery_copy')
    .select(['version', 'event_id'])
    .orderBy('version', 'desc')
    .executeTakeFirst();

  if (pair === undefined || recovery === undefined) {
    return null;
  }

  const held = await tx.db
    .selectFrom('vault_lock_copies')
    .select(['passkey_id', 'event_id'])
    .orderBy('passkey_id')
    .execute();

  const locked = await entries.listSealed(tx);
  const payloads = await tx.readPayloads([pair, recovery, ...held].map((row) => row.event_id));

  const publicKey = findLockPart(payloads.get(pair.event_id), 'publicKey');
  const salt = findLockPart(payloads.get(pair.event_id), 'salt');
  const recoveryCopy = findLockPart(payloads.get(recovery.event_id), 'copy');

  if (publicKey === null || salt === null || recoveryCopy === null) {
    throw new Error('the key pair of the lock is damaged, so nothing locked can be opened');
  }

  return {
    salt,
    publicKey,
    publicKeyDigest: pair.public_key_digest,
    copies: held.flatMap((row) => {
      const copy = findLockPart(payloads.get(row.event_id), 'copy');

      return copy === null ? [] : [{ passkeyID: row.passkey_id, copy }];
    }),
    recoveryCopy,
    recoveryVersion: recovery.version,
    locked: locked.sealed.length,
  };
}
