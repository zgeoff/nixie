import type { CredentialStore } from '@heynixie/credentials';
import type { ResolvedProfile } from '../types';
import { readStoredFingerprint } from './read-stored-fingerprint';

// True for a profile that names a stored key that no one has added yet. A start that needs the key
// leaves it for the first use then, so the admin page can add it.
export async function probeStoredKeyMissing(
  store: Pick<CredentialStore, 'readStoredInfo'>,
  profile: ResolvedProfile,
): Promise<boolean> {
  return (
    profile.credential?.backend === 'stored' &&
    (await readStoredFingerprint(store, profile)) === null
  );
}
