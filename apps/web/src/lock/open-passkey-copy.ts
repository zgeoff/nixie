import type { ContractOutputs } from '@heynixie/contract';
import { deriveWrapKey } from './derive-wrap-key';
import { LockCopyError } from './lock-copy-error';
import { openLockCopy } from './open-lock-copy';

type LockChallenge = NonNullable<ContractOutputs['passkeys']['challenge']['lock']>;

export interface PasskeyTap {
  readonly credentialID: string;

  // the PRF output of the tap on the vault salt as base64url; undefined when the passkey returned none
  readonly prfOutput: string | undefined;

  // the vault salt
  readonly salt: string | undefined;
}

// Opens the lock private key with the tapped passkey's own copy from the challenge, and returns its
// PKCS8 bytes. It throws when the passkey holds no copy, returned no PRF output, or its copy fails
// to open. The caller overwrites the bytes when its call ends.
export async function openPasskeyCopy(
  lock: LockChallenge,
  tap: PasskeyTap,
): Promise<Uint8Array<ArrayBuffer>> {
  const copy = lock.copies.find((held) => held.credentialID === tap.credentialID);

  if (copy === undefined) {
    throw new LockCopyError('no_copy', tap.credentialID);
  }

  if (tap.prfOutput === undefined || tap.salt === undefined) {
    throw new LockCopyError('no_prf', tap.credentialID);
  }

  const output = Uint8Array.fromBase64(tap.prfOutput, { alphabet: 'base64url' });

  try {
    const key = await deriveWrapKey(output, tap.salt, 'copy');
    const privateKey = await openLockCopy(copy.wrapped, key, tap.credentialID);

    if (privateKey === null) {
      throw new LockCopyError('bad_copy', tap.credentialID);
    }

    return privateKey;
  } finally {
    output.fill(0);
  }
}
