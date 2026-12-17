import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_MODELS } from '../constants.ts';
import { setProfileInput } from '../inputs/set-profile-input.ts';
import type { SetProfileInput } from '../inputs/set-profile-input.ts';
import { buildProfileInput } from '../profiles/build-profile-input.ts';
import { pickRouteMismatch } from '../profiles/pick-route-mismatch.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import type { ModelsOptions, ModelsScope, RouteProfile, StoredProfile } from '../types.ts';

const setProfileOutput = z.object({
  kind: z.enum(['applied', 'unchanged']),
  version: z.int(),
});

const setProfileRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-binding') }),
  z.object({ kind: z.literal('other-route'), field: z.enum(['api', 'baseURL', 'credential']) }),
  z.object({ kind: z.literal('invalid'), issue: z.string() }),
  z.object({ kind: z.literal('stale'), current: z.int() }),
]);

type SetProfileRefusal = z.infer<typeof setProfileRefusal>;

// Adds or replaces one profile. Only the model side is stored: the route is the binding's.
export function buildSetProfile<Profile extends RouteProfile, Prices>(
  options: ModelsOptions<Profile, Prices>,
): Operation<ModelsScope, SetProfileInput, z.infer<typeof setProfileOutput>, SetProfileRefusal> {
  return {
    description: "Adds or replaces a model profile on the deployment's model binding.",
    input: setProfileInput,
    output: setProfileOutput,
    refusal: setProfileRefusal,
    describeRefusal: describeSetProfileRefusal,
    impact: () => CHANGES_MODELS,
    describe: (input) => ({
      sentence: `Set the model profile ${input.profileID}`,
      fields: [
        { label: 'Model', value: input.model },
        { label: 'Effort', value: input.effort },
        { label: 'Context window', value: String(input.contextWindow) },
        { label: 'Prices', value: input.prices === null ? 'none' : 'set' },
      ],
    }),
    sources: () => [],
    apply: async (tx, input) => {
      if (options.bootstrap === null) {
        return refuse({ kind: 'no-binding' } as const);
      }

      const field = pickRouteMismatch(input, options.bootstrap.profile);

      if (field !== null) {
        return refuse({ kind: 'other-route', field } as const);
      }

      const fields = {
        model: input.model,
        effort: input.effort,
        cacheLifetime: input.cacheLifetime ?? null,
        maxTokens: input.maxTokens ?? null,
        contextWindow: input.contextWindow,
        prices: input.prices,
      };

      const parsed = options.parseProfile(buildProfileInput(options.bootstrap.profile, fields));

      if (parsed.kind === 'invalid') {
        return refuse({ kind: 'invalid', issue: parsed.issue } as const);
      }

      const prices = input.prices === null ? null : options.parsePrices(input.prices);

      if (prices?.kind === 'invalid') {
        return refuse({ kind: 'invalid', issue: prices.issue } as const);
      }

      const current = await modelsSettings.read(tx);

      const existing = current.values.profiles[input.profileID];

      // Saving the same fields again keeps the stamp, so it stops no request priced from them.
      const stored: StoredProfile = {
        ...fields,
        changedAtMs:
          existing !== undefined &&
          Bun.deepEquals({ ...existing, changedAtMs: 0 }, { ...fields, changedAtMs: 0 })
            ? existing.changedAtMs
            : tx.nowMs,
      };

      const changeOptions = input.base === undefined ? {} : { base: input.base };

      const changed = await modelsSettings.change(
        tx,
        { profiles: { ...current.values.profiles, [input.profileID]: stored } },
        changeOptions,
      );

      return match(changed)
        .with({ kind: 'applied' }, { kind: 'unchanged' }, (result) =>
          done({ kind: result.kind, version: result.version }),
        )
        .with({ kind: 'stale' }, (result) =>
          refuse({ kind: 'stale', current: result.current } as const),
        )
        .with({ kind: 'invalid' }, (result) =>
          refuse({
            kind: 'invalid',
            issue: result.issues.map((issue) => issue.message).join('; '),
          } as const),
        )
        .exhaustive();
    },
  };
}

function describeSetProfileRefusal(refusal: SetProfileRefusal): string {
  return match(refusal)
    .with(
      { kind: 'no-binding' },
      () =>
        'No model binding is configured, so no profile can run: set NIXIE_MODEL_API and the other NIXIE_MODEL_* settings first.',
    )
    .with(
      { kind: 'other-route' },
      (refused) =>
        `A profile runs only on the deployment's model binding, and its ${refused.field} differs. Leave ${refused.field} out, or set it to the binding's.`,
    )
    .with({ kind: 'invalid' }, (refused) => `The profile can't be saved: ${refused.issue}.`)
    .with(
      { kind: 'stale' },
      () => 'The model settings changed since you opened them. Reload them and try again.',
    )
    .exhaustive();
}
