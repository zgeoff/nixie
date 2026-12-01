import type { Secrets } from '../file/load-secrets';
import { readFingerprint } from '../fingerprint/read-fingerprint';
import type { HeldBackend } from '../held/types';
import { addStoredOwnValue } from './add-stored-own-value';

// Seals the key under the name, and returns its fingerprint. The value joins the live set of own
// values at once.
export async function writeStoredValue(
  backend: HeldBackend,
  secrets: Pick<Secrets, 'ownValues' | 'fingerprintKey'>,
  name: string,
  value: string,
): Promise<string> {
  const fingerprint = await readFingerprint(value, secrets.fingerprintKey);

  await backend.writeStored(name, value, fingerprint);

  addStoredOwnValue(secrets.ownValues, name, value);

  return fingerprint;
}
