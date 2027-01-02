import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CHANGES_IMAGES } from '../constants.ts';
import type { ProfileDeps } from '../draw/read-profiles.ts';
import { defaultProfileField, unpricedProfilesField } from '../settings/constants.ts';
import type { ImagesScope, ImagesSettings } from '../types.ts';

const changeSettingsInput = z.strictObject({
  defaultProfile: defaultProfileField
    .optional()
    .describe('The name of the profile that a draw takes when it names none.'),
  profiles: unpricedProfilesField
    .optional()
    .describe(
      'Every profile by its name, in place of those before. A saved price stays while the name, provider and model of its profile stay the same.',
    ),
});

const changeSettingsRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-provider'), provider: z.string() }),
  z.object({ kind: z.literal('no-profile'), profile: z.string() }),
]);

// A draw that is already queued keeps the model and the price it was asked with.
export function buildChangeSettings(
  deps: ProfileDeps,
): Operation<
  ImagesScope,
  z.infer<typeof changeSettingsInput>,
  null,
  z.infer<typeof changeSettingsRefusal>
> {
  return {
    description: 'Changes the models the assistant can draw with and selects the default profile.',
    input: changeSettingsInput,
    output: z.null(),
    refusal: changeSettingsRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'no-provider'
        ? `This nixie has no image provider ${refusal.provider}.`
        : `No profile is called ${refusal.profile}, so it can't be the default.`,
    impact: () => CHANGES_IMAGES,
    describe: () => ({ sentence: 'Change the profiles that draw pictures', fields: [] }),
    apply: async (tx, input) => {
      const current = await deps.settings.read(tx);

      const next = {
        defaultProfile: input.defaultProfile ?? current.values.defaultProfile,
        profiles:
          input.profiles === undefined
            ? current.values.profiles
            : buildPricedProfiles(input.profiles, current.values.profiles),
      };

      const known = new Set(deps.drawing.providers.map((provider) => provider.id));

      const stray = Object.values(next.profiles).find((profile) => !known.has(profile.provider));

      if (stray !== undefined) {
        return refuse({ kind: 'no-provider', provider: stray.provider });
      }

      if (!Object.hasOwn(next.profiles, next.defaultProfile)) {
        return refuse({ kind: 'no-profile', profile: next.defaultProfile });
      }

      const changed = await deps.settings.change(tx, next);

      invariant(
        changed.kind === 'applied' || changed.kind === 'unchanged',
        'the input fits the schema of the settings',
      );

      return done(null);
    },
  };
}

// Each profile with its saved price, which it keeps only while its provider and model stay the same.
function buildPricedProfiles(
  profiles: z.infer<typeof unpricedProfilesField>,
  saved: ImagesSettings['profiles'],
): ImagesSettings['profiles'] {
  return Object.fromEntries(
    Object.entries(profiles).map(([name, profile]) => {
      const before = saved[name];

      const isSameModel =
        before?.provider === profile.provider &&
        before.model === profile.model &&
        before.connectionID === profile.connectionID;

      return [
        name,
        isSameModel && before.dollars !== undefined
          ? { ...profile, dollars: before.dollars }
          : profile,
      ];
    }),
  );
}
