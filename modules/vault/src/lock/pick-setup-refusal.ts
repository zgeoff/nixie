export interface SetupState {
  // the digest of the vault's lock public key now, and of the one that the setup's challenge
  // returned; null for no lock key pair
  readonly currentLockKey: string | null;
  readonly boundLockKey: string | null;

  // whether the setup brings a public key, as only the one that makes the lock key pair does
  readonly hasPublicKey: boolean;

  // whether the passkey holds a lock copy already, and how many other live passkeys hold one
  readonly holdsCopy: boolean;
  readonly otherCopyCount: number;
}

export type SetupRefusal = 'lock_key_exists' | 'no_lock_key' | 'last_copy';

// Why a setup stores nothing, or null when it may. A copy is stored only for the lock key pair that
// its challenge returned, a public key only into a vault with none, and a replacement never over the
// vault's only copy, because nothing could repair a replacement that fails to open.
export function pickSetupRefusal(state: SetupState): SetupRefusal | null {
  if (state.hasPublicKey) {
    return state.currentLockKey === null && state.boundLockKey === null ? null : 'lock_key_exists';
  }

  if (state.currentLockKey !== state.boundLockKey) {
    return 'lock_key_exists';
  }

  if (state.currentLockKey === null) {
    return 'no_lock_key';
  }

  return state.holdsCopy && state.otherCopyCount === 0 ? 'last_copy' : null;
}
