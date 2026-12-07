import type { LockChallenge } from '../types';
import type { ChallengeFor } from './challenge-for';

type LockedBinding = Extract<ChallengeFor, { kind: 'locked_answer' }>;

interface IssuedLock {
  readonly publicKey: string | null;
  readonly copies: LockChallenge['copies'];
  readonly recoveryCopy?: string | null;
}

export interface BoundLockChallenge {
  readonly binding: ChallengeFor;
  readonly prfSalt: string;
  readonly lock: IssuedLock;
}

// The binding holds the public key's digest, and for a new recovery code the recovery copy's key
// store ID, so the call that answers the challenge is refused once either has changed. Only a
// setup's reply carries the recovery copy.
export function bindLockChallenge(
  binding: LockedBinding,
  challenge: LockChallenge,
): BoundLockChallenge {
  if (binding.op === 'recovery_code') {
    return {
      binding: {
        kind: 'locked_answer',
        op: binding.op,
        lockKey: challenge.lockKey,
        recoveryKeyID: challenge.recoveryKeyID,
      },
      prfSalt: challenge.prfSalt,
      lock: { publicKey: challenge.publicKey, copies: challenge.copies },
    };
  }

  return {
    binding: { kind: 'locked_answer', op: binding.op, lockKey: challenge.lockKey },
    prfSalt: challenge.prfSalt,
    lock: {
      publicKey: challenge.publicKey,
      copies: challenge.copies,
      recoveryCopy: challenge.recoveryCopy,
    },
  };
}
