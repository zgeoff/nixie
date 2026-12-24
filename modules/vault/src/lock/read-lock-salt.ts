import type { LocksReadTx } from './types.ts';

// What every passkey derives its key from until a pair is set up, which then keeps it. It is no
// secret, and it is the same in each call, so nothing has to store it before there is a lock.
export function readLockSalt(tx: Pick<LocksReadTx, 'fingerprint'>): string {
  return Buffer.from(tx.fingerprint('the salt of the lock'), 'hex').toString('base64url');
}
