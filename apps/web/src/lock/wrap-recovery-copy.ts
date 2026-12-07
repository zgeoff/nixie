import { deriveWrapKey } from './derive-wrap-key';
import { LockSetupError } from './lock-setup-error';
import { openLockCopy } from './open-lock-copy';
import { probeLockKeyPair } from './probe-lock-key-pair';
import { wrapLockCopy } from './wrap-lock-copy';

export interface RecoveryWrap {
  // the 32 bytes of the recovery code
  readonly code: Uint8Array<ArrayBuffer>;

  // the vault salt
  readonly salt: string;

  // the lock public key that the private key belongs to
  readonly publicKey: string;
}

// Wraps the lock private key under a recovery code, and checks that the wrapped copy opens to the
// key of the lock public key before anything sends it, because nothing repairs a recovery copy that
// fails to open.
export async function wrapRecoveryCopy(
  privateKey: Uint8Array<ArrayBuffer>,
  wrap: RecoveryWrap,
): Promise<string> {
  const key = await deriveWrapKey(wrap.code, wrap.salt, 'recovery');
  const copy = await wrapLockCopy(privateKey, key, 'recovery');
  const opened = await openLockCopy(copy, key, 'recovery');
  const isPair = await probeLockKeyPair(opened ?? new Uint8Array(0), wrap.publicKey);

  opened?.fill(0);

  if (opened === null || !isPair) {
    throw new LockSetupError('bad_wrap');
  }

  return copy;
}
