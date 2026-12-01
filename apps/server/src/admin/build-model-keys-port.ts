import type { ModelKeySlot, ModelKeysPort } from '@heynixie/api';
import type { CredentialStore } from '@heynixie/credentials';
import { parseStoredReference } from '@heynixie/credentials';
import type { ModelsConfig } from '@heynixie/models';

interface ModelKeysOptions {
  readonly models: Pick<ModelsConfig, 'profiles'>;
  readonly store: Pick<CredentialStore, 'writeStored' | 'readStoredInfo'>;
}

// The admin page's way to the keys that model profiles name as `stored:<name>`. A name that no
// profile holds is refused, so the page cannot fill the store with keys that nothing reads.
export function buildModelKeysPort(options: ModelKeysOptions): ModelKeysPort {
  const profilesByName = collectStoredProfiles(options.models);

  return {
    readSlots: async (): Promise<readonly ModelKeySlot[]> => {
      const info = await options.store.readStoredInfo();

      return [...profilesByName].map(([name, profiles]) => {
        const stored = info.find((entry) => entry.name === name);

        return {
          name,
          profiles,
          fingerprint: stored?.fingerprint ?? null,
          updatedAtMs: stored?.updatedAtMs ?? null,
        };
      });
    },
    write: async (name, value, guard) => {
      if (!profilesByName.has(name)) {
        return { kind: 'unknown_name' };
      }

      const fingerprint = await options.store.writeStored(name, value, guard);

      return fingerprint === null ? { kind: 'refused' } : { kind: 'stored', fingerprint };
    },
  };
}

// The profile IDs that name each stored credential, by the credential's name.
function collectStoredProfiles(models: Pick<ModelsConfig, 'profiles'>): Map<string, string[]> {
  const byName = new Map<string, string[]>();

  for (const profile of Object.values(models.profiles)) {
    const name = parseStoredReference(profile.credential);

    if (name !== null) {
      byName.set(name, [...(byName.get(name) ?? []), profile.id]);
    }
  }

  return byName;
}
