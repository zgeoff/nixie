import type { ChallengeFor } from '@heynixie/api';

export interface BoundLock {
  // the digest of the lock public key that the challenge returned, or null for none
  readonly lockKey: string | null;

  // the key store ID of the recovery copy that a recovery_code challenge returned, or null
  readonly recoveryKeyID: string | null;
}

export interface LockBinding {
  // the check that the assertion must answer
  readonly binding: ChallengeFor;

  // what that check binds of the lock key pair; null when the assertion's challenge is not one for
  // this op, and the binding then matches no challenge that the server issues
  readonly bound: BoundLock | null;
}

// The check that a call on the lock key pair verifies its assertion against. The kind and the op are
// the call's own, so a tap for any other check fails. Only the values that the server bound when it
// issued the challenge come from the pending challenge.
export function buildLockBinding(
  pending: ChallengeFor | null,
  op: 'set_up' | 'recovery_code',
): LockBinding {
  if (
    pending === null ||
    pending.kind !== 'locked_answer' ||
    pending.op !== op ||
    pending.lockKey === undefined
  ) {
    return { binding: { kind: 'locked_answer', op }, bound: null };
  }

  if (op === 'set_up') {
    return {
      binding: { kind: 'locked_answer', op, lockKey: pending.lockKey },
      bound: { lockKey: pending.lockKey, recoveryKeyID: null },
    };
  }

  const recoveryKeyID = pending.recoveryKeyID ?? null;

  return {
    binding: { kind: 'locked_answer', op, lockKey: pending.lockKey, recoveryKeyID },
    bound: { lockKey: pending.lockKey, recoveryKeyID },
  };
}
