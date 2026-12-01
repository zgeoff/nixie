import type { WriteGuard } from '@heynixie/log/records';
import type { Secrets } from '../file/load-secrets';
import { readFingerprint } from '../fingerprint/read-fingerprint';
import type { HeldBackend } from '../held/types';
import { addStoredOwnValue } from './add-stored-own-value';

interface StoredWrite {
  readonly name: string;
  readonly value: string;
  readonly guard: WriteGuard | undefined;
}

// Seals the key under the name, and returns its fingerprint, or null when the guard refused the
// write. The value joins the live set of own values at once, and a refused one never joins.
export async function writeStoredValue(
  backend: HeldBackend,
  secrets: Pick<Secrets, 'ownValues' | 'fingerprintKey'>,
  write: StoredWrite,
): Promise<string | null> {
  const fingerprint = await readFingerprint(write.value, secrets.fingerprintKey);
  const result = await backend.writeStored(write.name, write.value, fingerprint, write.guard);

  if (result === 'refused') {
    return null;
  }

  addStoredOwnValue(secrets.ownValues, write.name, write.value);

  return fingerprint;
}
