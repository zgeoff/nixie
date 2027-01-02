import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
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
      'Every profile by its name, in place of those before. A saved price stays while its profile name, account, provider and model stay the same.',
    ),
});

const changeSettingsRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unsupported'), profile: z.string() }),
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
  const readTargets = async (
    tx: ReadTx<ImagesScope>,
    input: z.infer<typeof changeSettingsInput>,
  ) => {
    const current = await deps.settings.read(tx);

    const profiles = input.profiles ?? current.values.profiles;
    const targets = [];

    for (const [name, profile] of Object.entries(profiles)) {
      const id = profile.connectionID;
      const account = id === undefined ? null : await deps.drawing.describe(tx.wired, id);
      const old = current.values.profiles[name];

      const unchanged =
        old?.connectionID === id &&
        old?.provider === profile.provider &&
        old?.model === profile.model;

      const selected = input.defaultProfile === name;

      const supported =
        account === null || (account.providerID === profile.provider && account.origin !== null);

      targets.push({ account, profile, name, unsupported: !supported && (!unchanged || selected) });
    }

    return { current: current.values, targets };
  };

  return {
    description:
      'Chooses the account and model for each picture profile and sets the default profile. Use it to add or change profiles after reading them with images_read_settings. Give the account permission to draw separately.',
    input: changeSettingsInput,
    output: z.null(),
    refusal: changeSettingsRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'no-provider' }, (one) => `This nixie has no image provider ${one.provider}.`)
        .with(
          { kind: 'no-profile' },
          (one) => `No profile is called ${one.profile}, so it can't be the default.`,
        )
        .with(
          { kind: 'unsupported' },
          (one) => `Choose a picture account at the provider of ${one.profile}.`,
        )
        .exhaustive(),
    check: async (input, tx) => {
      const read = await readTargets(tx, input);

      const invalid = read.targets.find((entry) => entry.unsupported);

      return invalid === undefined
        ? undefined
        : refuse({ kind: 'unsupported', profile: invalid.name } as const);
    },
    impact: async (input, tx) => {
      const read = await readTargets(tx, input);

      return {
        ...CHANGES_IMAGES,
        uses: read.targets.flatMap((entry) => entry.account?.uses ?? []),
      };
    },
    describe: async (input, tx) => {
      const read = await readTargets(tx, input);

      return {
        sentence: 'Change the profiles that draw pictures',
        fields: [
          { label: 'Default profile', value: input.defaultProfile ?? read.current.defaultProfile },
          ...read.targets.map((item) => ({
            label: item.name,
            value: [
              item.profile.provider,
              item.account?.label ?? 'No account',
              item.profile.model,
              item.account?.origin,
            ]
              .filter(Boolean)
              .join(' · '),
          })),
        ],
        basis: JSON.stringify([read.current, read.targets.map((item) => item.account?.basis)]),
      };
    },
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
