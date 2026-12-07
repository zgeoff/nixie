import { readSealedValue } from '../seal/read-sealed-value';
import type { VaultContext } from '../types';
import { buildSecretContext } from './build-secret-context';
import { decryptText } from './decrypt-text';

interface LockedSecretRef {
  readonly entryID: string;
  readonly secretKeyID: string;
}

export interface LockedSecret {
  readonly secret: string;

  // the key that opened the secret
  readonly key: CryptoKey;
}

// Opens a locked entry's secret with its secret key, or null when the sealed secret is gone, the
// key does not open it, or the caller has no key left. The key is taken only once the sealed secret
// is read, so a key whose limit passed during that read opens nothing.
export async function readLockedSecret(
  context: VaultContext,
  entry: LockedSecretRef,
  takeKey: () => CryptoKey | null,
): Promise<LockedSecret | null> {
  const sealed = await readSealedValue(context.log, entry.secretKeyID, 'locked_secret');

  const key = takeKey();

  if (sealed === null || key === null) {
    return null;
  }

  const secret = await decryptText(key, buildSecretContext(entry.entryID), sealed);

  return secret === null ? null : { secret, key };
}
