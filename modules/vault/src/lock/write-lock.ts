import { SecretRefusedError } from '@heynixie/secrets';
import type { PutTx } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { parseLockPublicKey } from './cipher/parse-lock-public-key.ts';
import { sealLockKey } from './cipher/seal-lock-key.ts';
import { LOCK_KINDS, LOCK_SUBJECT_TYPE } from './constants.ts';
import { readLockView } from './read-lock-view.ts';
import type { Entries, LockOptions, LocksWriteTx } from './types.ts';

const KEY_BYTES = 32;

interface LockParts {
  readonly entries: Entries;
  readonly options: Pick<LockOptions, 'isPasskeyLive'>;
}

// Seals the secrets under a new key and that key to the public half, so only the private half, which
// nixie never has, opens them again. Each value that nixie could open is forgotten in the same write.
export async function writeLock(
  tx: LocksWriteTx,
  parts: LockParts,
  action: PutTx['action'],
  refs: readonly string[],
): Promise<string> {
  const view = await readLockView(tx, parts.entries, parts.options);

  if (view === null) {
    throw new SecretRefusedError('set up locks before you lock a secret');
  }

  if (view.copies.length === 0) {
    throw new SecretRefusedError(
      'no passkey opens the locks now, so give one a copy with the recovery code first',
    );
  }

  const publicKey = parseLockPublicKey(view.publicKey);

  invariant(publicKey !== null, 'nixie keeps only a public key that it can seal to');

  const lock = tx.newSubject(LOCK_SUBJECT_TYPE);
  const key = crypto.getRandomValues(new Uint8Array(KEY_BYTES));

  await tx.append({
    kind: LOCK_KINDS.made,
    subject: lock,
    clear: { lockID: lock.id },
    copies: [],
    payload: { sealedKey: sealLockKey(key, publicKey.key) },
  });

  await parts.entries.sealUnder(
    { wired: tx.wired, ...(action === undefined ? {} : { action }) },
    refs,
    {
      keyID: lock.id,
      key,
    },
  );

  key.fill(0);

  return lock.id;
}
