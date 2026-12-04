import { readSealedValue } from '../seal/read-sealed-value';
import type { VaultContext } from '../types';
import { buildSecretContext } from './build-secret-context';
import { decryptText } from './decrypt-text';

interface LockedSecretRef {
  readonly entryID: string;
  readonly secretKeyID: string;
}

// Opens a locked entry's secret with its secret key, or null when the sealed secret is gone
export async function readLockedSecret(
  context: VaultContext,
  entry: LockedSecretRef,
  key: CryptoKey,
): Promise<string | null> {
  const sealed = await readSealedValue(context.log, entry.secretKeyID, 'locked_secret');

  return sealed === null ? null : decryptText(key, buildSecretContext(entry.entryID), sealed);
}
