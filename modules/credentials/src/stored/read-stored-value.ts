import type { Secrets } from '../file/load-secrets';
import { MissingStoredCredentialError } from '../file/missing-stored-credential-error';
import type { HeldBackend } from '../held/types';
import { addStoredOwnValue } from './add-stored-own-value';

// A profile whose stored key is missing fails, and never falls back to the sandbox host's.
export async function readStoredValue(
  backend: HeldBackend,
  ownValues: Secrets['ownValues'],
  name: string,
): Promise<string> {
  const secret = await backend.readStored(name);

  if (secret === null) {
    throw new MissingStoredCredentialError(name);
  }

  addStoredOwnValue(ownValues, name, secret.value);

  return secret.value;
}
