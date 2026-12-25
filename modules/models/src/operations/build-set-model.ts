import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { isInUse } from '../choices/is-in-use.ts';
import { readChoices } from '../choices/read-choices.ts';
import { CHANGES_MODELS } from '../constants.ts';
import { addedModelSchema } from '../settings/added-model-schema.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';

const setModelInput = z.strictObject({
  provider: z.string().describe("The provider's ID, as models.read gives it."),
  id: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe("The model's ID at the provider, such as garden/thistle-2."),
  model: addedModelSchema
    .nullable()
    .describe('What nixie needs to know of it. null takes away a model that you typed in.'),
});

const setModelRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-provider'), provider: z.string() }),
  z.object({ kind: z.literal('is-listed'), name: z.string(), model: z.string() }),
  z.object({ kind: z.literal('in-use'), model: z.string() }),
]);

type SetModelInput = z.infer<typeof setModelInput>;

type SetModelRefusal = z.infer<typeof setModelRefusal>;

// Keeps what the user says of a model that the shipped list lacks.
export function buildSetModel<Profile>(
  deps: ModelsDeps<Profile>,
): Operation<ModelsScope, SetModelInput, null, SetModelRefusal> {
  const find = (id: string) => deps.providers.find((provider) => provider.id === id);

  return {
    description:
      "Adds a model that a provider's list lacks. With null it takes one that you added away.",
    input: setModelInput,
    output: z.null(),
    refusal: setModelRefusal,
    describeRefusal: describeSetModelRefusal,
    impact: () => CHANGES_MODELS,
    describe: (input) => ({
      sentence:
        input.model === null
          ? `Take your entry for ${input.id} away`
          : `Set what nixie knows of ${input.id}`,
      fields: [{ label: 'Provider', value: find(input.provider)?.name ?? input.provider }],
    }),
    apply: async (tx, input) => {
      const provider = find(input.provider);

      if (provider === undefined) {
        return refuse({ kind: 'no-provider', provider: input.provider } as const);
      }

      if (provider.models.some((model) => model.id === input.id)) {
        return refuse({ kind: 'is-listed', name: provider.name, model: input.id } as const);
      }

      const read = await readChoices(tx, deps);

      const others = read.added.filter(
        (entry) => entry.provider !== provider.id || entry.id !== input.id,
      );

      const isRemoved = input.model === null && others.length < read.added.length;

      if (isRemoved && isInUse(read.choices, { provider: provider.id, model: input.id })) {
        return refuse({ kind: 'in-use', model: input.id } as const);
      }

      const own =
        input.model === null ? [] : [{ provider: provider.id, id: input.id, model: input.model }];

      await modelsSettings.change(tx, { added: [...others, ...own] });

      return done(null);
    },
  };
}

function describeSetModelRefusal(refusal: SetModelRefusal): string {
  return match(refusal)
    .with({ kind: 'no-provider' }, (refused) => `This nixie has no provider ${refused.provider}.`)
    .with(
      { kind: 'is-listed' },
      (refused) =>
        `nixie already lists ${refused.model} for ${refused.name}, so there is nothing to add.`,
    )
    .with(
      { kind: 'in-use' },
      (refused) =>
        `${refused.model} is still chosen. Choose another model in its place, then remove it.`,
    )
    .exhaustive();
}
