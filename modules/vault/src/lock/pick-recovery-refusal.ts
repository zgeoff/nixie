export interface RecoveryState {
  // the digest of the vault's lock public key and the key store ID of its recovery copy now, and
  // the ones that the challenge returned; null for no lock key pair
  readonly currentLockKey: string | null;
  readonly currentRecoveryKeyID: string | null;
  readonly boundLockKey: string | null;
  readonly boundRecoveryKeyID: string | null;

  // whether the passkey that answered holds a lock copy
  readonly holdsCopy: boolean;
}

export type RecoveryRefusal = 'no_lock_key' | 'lock_key_exists' | 'no_copy';

// Why a new recovery copy is not stored, or null when it may be. It replaces only the recovery copy
// that its challenge returned, so of 2 replacements made from one challenge state the second is
// refused, and only a passkey that holds a lock copy may replace it.
export function pickRecoveryRefusal(state: RecoveryState): RecoveryRefusal | null {
  if (state.currentLockKey === null && state.boundLockKey === null) {
    return 'no_lock_key';
  }

  if (
    state.currentLockKey !== state.boundLockKey ||
    state.currentRecoveryKeyID !== state.boundRecoveryKeyID
  ) {
    return 'lock_key_exists';
  }

  return state.holdsCopy ? null : 'no_copy';
}
