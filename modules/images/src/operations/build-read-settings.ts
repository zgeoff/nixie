import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_IMAGES } from '../constants.ts';
import { imageModel } from '../draw/constants.ts';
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

const catalogue = z.object({
  connectionID: z.string(),
  provider: z.string(),
  isStale: z.boolean(),
  models: z.array(imageModel),
});

const readSettingsOutput = z.object({
  defaultProfile: defaultProfileField,
  profiles: profilesField,
  providers: z.array(listedProvider),
  catalogues: z.array(catalogue).optional(),
});

export function buildReadSettings(
  deps: ProfileDeps,
): Operation<ImagesScope, z.infer<typeof readSettingsInput>, z.infer<typeof readSettingsOutput>> {
  return {
    description:
      'Reads drawing profiles, their selected accounts and prices. A provider is available when at least one account permits pictures. Check the permissions of the chosen account before drawing.',
    input: readSettingsInput,
    output: readSettingsOutput,
    impact: () => READS_IMAGES,
    describe: () => ({ sentence: 'Read the settings of images', fields: [] }),
    apply: async (tx) => {
      const settings = await deps.settings.read(tx);
      const accounts = await deps.drawing.list(tx.wired);

      const catalogues = accounts.flatMap((account) => {
        const parsed = catalogue.safeParse(account);

        return parsed.success && (parsed.data.models.length > 0 || parsed.data.isStale)
          ? [parsed.data]
          : [];
      });

      return done({
        ...settings.values,
        ...(catalogues.length === 0 ? {} : { catalogues }),
        providers: deps.drawing.providers.map((provider) => {
          const models = provider.models?.flatMap((model) => {
            const parsed = imageModel.safeParse(model);

            return parsed.success ? [parsed.data] : [];
          });

          return {
            id: provider.id,
            name: provider.name,
            ...(models === undefined ? {} : { models }),
            isConnected: accounts.some((item) => item.provider === provider.id),
          };
        }),
      });
    },
  };
}
