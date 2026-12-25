import type { ReadTx } from '@heynixie/kernel';
import type { ImagesSettingsStore } from '../settings/build-images-settings.ts';
import type { ImageProvider, ImagesScope } from '../types.ts';
import type { ListedProfile } from './constants.ts';
import { readConnected } from './read-connected.ts';

export interface ProfileDeps {
  readonly settings: ImagesSettingsStore;
  readonly providers: readonly ImageProvider[];
}

// Each profile in force, with whether its provider has a key. A profile whose provider this nixie no
// longer has reads as not connected.
export async function readProfiles(
  tx: ReadTx<ImagesScope>,
  deps: ProfileDeps,
): Promise<readonly ListedProfile[]> {
  const read = await deps.settings.read(tx);
  const connected = await readConnected(tx, deps.providers);

  return Object.entries(read.values.profiles).map(([profile, facts]) => ({
    profile,
    model: facts.model,
    isConnected: connected.has(facts.provider),
    isDefault: profile === read.values.defaultProfile,
  }));
}
