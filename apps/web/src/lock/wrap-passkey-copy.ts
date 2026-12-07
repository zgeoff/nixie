import { deriveWrapKey } from './derive-wrap-key';
import { openLockCopy } from './open-lock-copy';
import { probeLockKeyPair } from './probe-lock-key-pair';
import { wrapLockCopy } from './wrap-lock-copy';

export interface CopyHolder {
  readonly credentialID: string;

  // the passkey's PRF output on the vault salt, and the vault salt, each as base64url
  readonly prfOutput: string;
  readonly salt: string;

  // the lock public key that the private key must belong to
  readonly publicKey: string;
}

// Wraps the lock private key for one passkey, then opens the wrap and checks that it holds the
// private key of the lock public key. Null when the check fails, so the web client never sends a
// copy that fails to open. The PRF output is overwritten on return.
export async function wrapPasskeyCopy(
  privateKey: Uint8Array<ArrayBuffer>,
  holder: CopyHolder,
): Promise<string | null> {
  const output = new Uint8Array(32);

  try {
    output.setFromBase64(holder.prfOutput, { alphabet: 'base64url' });

    const key = await deriveWrapKey(output, holder.salt, 'copy');
    const copy = await wrapLockCopy(privateKey, key, holder.credentialID);
    const opened = await openLockCopy(copy, key, holder.credentialID);
    const isPair = await probeLockKeyPair(opened ?? new Uint8Array(0), holder.publicKey);

    const isSound = opened !== null && isPair;

    opened?.fill(0);

    return isSound ? copy : null;
  } finally {
    output.fill(0);
  }
}
