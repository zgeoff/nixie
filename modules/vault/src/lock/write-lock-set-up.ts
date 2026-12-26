import type { LockPublicKey } from './cipher/parse-lock-public-key.ts';
import { LOCK_KINDS, LOCK_SUBJECT_TYPE } from './constants.ts';
import type { LocksWriteTx } from './types.ts';
import { writeRecoveryCopy } from './write-recovery-copy.ts';

export interface LockSetUp {
  readonly publicKey: LockPublicKey;
  readonly salt: string;
  readonly recoveryCopy: string;
}

// Keeps the public half of a new key pair with the recovery copy of its private half.
export async function writeLockSetUp(tx: LocksWriteTx, setUp: LockSetUp): Promise<void> {
  await tx.append({
    kind: LOCK_KINDS.setUp,
    subject: tx.newSubject(LOCK_SUBJECT_TYPE),
    clear: { publicKeyDigest: setUp.publicKey.digest },
    copies: [],
    payload: { publicKey: setUp.publicKey.text, salt: setUp.salt },
  });

  await writeRecoveryCopy(tx, setUp.recoveryCopy);
}
