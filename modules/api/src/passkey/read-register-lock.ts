import type { APIContext } from '../types';
import type { LockChallenge } from './types';

export interface RegisterLock {
  // the vault salt, as base64url
  readonly prfSalt: string;
  readonly publicKey: string;
  readonly copies: LockChallenge['copies'];

  // the digest of the public key, which the challenge binds
  readonly lockKey: string;
}

// What adding a passkey needs of the vault's lock key pair, or null while the vault is off or has no
// lock key pair. It makes no salt, so adding a passkey changes nothing in a vault with no pair.
export async function readRegisterLock(
  context: Pick<APIContext, 'readVaultLock'>,
): Promise<RegisterLock | null> {
  const reader = context.readVaultLock?.() ?? null;

  if (reader === null) {
    return null;
  }

  const challenge = await reader.readLockChallenge();

  if (challenge === null || challenge.publicKey === null || challenge.lockKey === null) {
    return null;
  }

  return {
    prfSalt: challenge.prfSalt,
    publicKey: challenge.publicKey,
    copies: challenge.copies,
    lockKey: challenge.lockKey,
  };
}
