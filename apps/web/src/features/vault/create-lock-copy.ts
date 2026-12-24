import { deriveWrapKey } from './cipher/derive-wrap-key.ts';
import { openLockCopy } from './cipher/open-lock-copy.ts';
import { probeLockKeyPair } from './cipher/probe-lock-key-pair.ts';
import { wrapLockCopy } from './cipher/wrap-lock-copy.ts';
import type { KeyBytes } from './types.ts';

export interface CopyHolder {
  // What the passkey derived, or the 32 bytes of the recovery code.
  readonly material: KeyBytes;
  readonly salt: string;

  // The passkey's credential, or null for the recovery copy.
  readonly credentialID: string | null;

  // The public half that the private half must belong to.
  readonly publicKey: string;
}

// Encrypts the private half for one holder, then opens the copy once. null when it didn't open to the
// private half of that public key, so nixie is never sent a copy that opens nothing.
export async function createLockCopy(
  privateKey: KeyBytes,
  holder: CopyHolder,
): Promise<string | null> {
  const bound = holder.credentialID ?? 'recovery';
  const kind = holder.credentialID === null ? 'recovery' : 'copy';

  const key = await deriveWrapKey(holder.material, holder.salt, kind);
  const copy = await wrapLockCopy(privateKey, key, bound);
  const opened = await openLockCopy(copy, key, bound);

  if (opened === null) {
    return null;
  }

  const isPair = await probeLockKeyPair(opened, holder.publicKey);

  opened.fill(0);

  return isPair ? copy : null;
}
