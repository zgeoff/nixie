import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_IMAGES } from '../constants.ts';
import { imageModel } from '../draw/constants.ts';
import { readConnected } from '../draw/read-connected.ts';
import type { ProfileDeps } from '../draw/read-profiles.ts';
import { defaultProfileField, profilesField } from '../settings/constants.ts';
import type { ImagesScope } from '../types.ts';

const readSettingsInput = z.strictObject({});

const listedProvider = z.object({
  id: z.string(),
  name: z.string(),
  isConnected: z.boolean(),
  models: z.array(imageModel).optional(),
});

const readSettingsOutput = z.object({
  defaultProfile: defaultProfileField,
  profiles: profilesField,
  providers: z.array(listedProvider),
});

export function buildReadSettings(
  deps: ProfileDeps,
): Operation<ImagesScope, z.infer<typeof readSettingsInput>, z.infer<typeof readSettingsOutput>> {
  return {
    description:
      'Reads the profiles that draw pictures, their prices, and which provider has a key.',
    input: readSettingsInput,
    output: readSettingsOutput,
    impact: () => READS_IMAGES,
    describe: () => ({ sentence: 'Read the settings of images', fields: [] }),
    apply: async (tx) => {
      const settings = await deps.settings.read(tx);
      const connected = await readConnected(tx, deps.providers);

      return done({
        ...settings.values,
        providers: deps.providers.map((provider) => ({
          id: provider.id,
          name: provider.name,
          ...(provider.models === undefined
            ? {}
            : {
                models: provider.models.flatMap((candidate) => {
                  const parsed = imageModel.safeParse(candidate);

                  return parsed.success ? [parsed.data] : [];
                }),
              }),
          isConnected: connected.has(provider.id),
        })),
      });
    },
  };
}
