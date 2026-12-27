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

  const listed: ListedProfile[] = [];

  for (const [profile, facts] of Object.entries(read.values.profiles)) {
    const provider = deps.providers.find((candidate) => candidate.id === facts.provider);
    const spec = provider?.models?.find((candidate) => candidate.model === facts.model);
    const editor = facts.editReferences !== undefined;

    listed.push({
      profile,
      provider: facts.provider,
      name: spec?.name ?? facts.model,
      description: spec?.description ?? '',
      generate: spec?.generate ?? !editor,
      edit: spec?.edit ?? (editor || provider?.takes.source === true),
      maxReferences:
        spec?.maxReferences ??
        facts.editReferences ??
        (provider?.takes.references === true ? 4 : 0),
      dollars: facts.dollars,
      ...(spec?.extraReference === undefined ? {} : { extraReference: spec.extraReference }),
      model: facts.model,
      isConnected: connected.has(facts.provider),
      isDefault: profile === read.values.defaultProfile,
    });
  }

  return listed;
}
