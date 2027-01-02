import type { ReadTx } from '@heynixie/kernel';
import type { ImagesSettingsStore } from '../settings/build-images-settings.ts';
import type { DrawingService, ImagesScope } from '../types.ts';
import { imageModel } from './constants.ts';
import type { ListedProfile } from './constants.ts';

export interface ProfileDeps {
  readonly settings: ImagesSettingsStore;
  readonly drawing: DrawingService;
}

// Each profile in force, with whether its provider has a key. A profile whose provider this nixie no
// longer has reads as not connected.
export async function readProfiles(
  tx: ReadTx<ImagesScope>,
  deps: ProfileDeps,
): Promise<readonly ListedProfile[]> {
  const read = await deps.settings.read(tx);
  const accounts = await deps.drawing.list(tx.wired);

  const listed: ListedProfile[] = [];

  for (const [profile, facts] of Object.entries(read.values.profiles)) {
    const provider = deps.drawing.providers.find((candidate) => candidate.id === facts.provider);

    const account = accounts.find(
      (item) => item.connectionID === facts.connectionID && item.provider === facts.provider,
    );

    const discovered = imageModel.array().safeParse(account?.models);

    const spec =
      discovered.data?.find((candidate) => candidate.model === facts.model) ??
      imageModel.safeParse(provider?.models?.find((candidate) => candidate.model === facts.model))
        .data;

    const editor = facts.editReferences !== undefined;

    listed.push({
      ...spec,
      ...(facts.connectionID === undefined ? {} : { connectionID: facts.connectionID }),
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
      dollars: facts.dollars ??
        spec?.dollars ?? { '1024x1024': null, '1536x1024': null, '1024x1536': null },
      model: facts.model,
      isConnected: account !== undefined,
      isDefault: profile === read.values.defaultProfile,
    });
  }

  return listed;
}
