import type { CredentialStore } from '@heynixie/credentials';
import type { ResolvedProfile } from '../types';

// The fingerprint of the key that the profile's stored credential holds now, which changes when the
// admin page replaces the key. Null for a profile that names no stored key, and for a stored name
// that holds no key yet.
export async function readStoredFingerprint(
  store: Pick<CredentialStore, 'readStoredInfo'>,
  profile: ResolvedProfile,
): Promise<string | null> {
  const credential = profile.credential;

  if (credential?.backend !== 'stored') {
    return null;
  }

  const stored = await store.readStoredInfo();

  return stored.find((info) => info.name === credential.name)?.fingerprint ?? null;
}
