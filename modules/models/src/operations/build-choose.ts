import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_MODELS } from '../constants.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import type { Choice, ModelsScope, ModelsValues, Provider } from '../types.ts';

const choiceInput = z.strictObject({
  provider: z.string(),
  model: z.string(),
  effort: z.string().optional().describe("The model's usual effort when left out."),
});

const chooseInput = z.strictObject({
  conversation: choiceInput.optional(),
  task: choiceInput
    .nullable()
    .optional()
    .describe('null for the same model as the conversation. Left out, it stays as it is.'),
});

const effortList = z.array(z.string());

const chooseRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-provider'), provider: z.string() }),
  z.object({ kind: z.literal('no-model'), name: z.string(), model: z.string() }),
  z.object({
    kind: z.literal('no-effort'),
    model: z.string(),
    effort: z.string(),
    efforts: effortList,
  }),
]);

type ChooseRefusal = z.infer<typeof chooseRefusal>;

// Chooses what the conversation and tasks run on. It touches no key, and it takes a provider that isn't
// connected yet: the role then waits for it.
export function buildChoose<Profile>(
  providers: readonly Provider<Profile>[],
): Operation<ModelsScope, z.infer<typeof chooseInput>, null, ChooseRefusal> {
  return {
    description: 'Chooses the models that the conversation and tasks run on.',
    input: chooseInput,
    output: z.null(),
    refusal: chooseRefusal,
    describeRefusal: describeChooseRefusal,
    impact: () => CHANGES_MODELS,
    describe: (input) => ({
      sentence: 'Choose the models',
      fields: [
        ...(input.conversation === undefined
          ? []
          : [{ label: 'Conversation', value: formatChoice(providers, input.conversation) }]),
        ...(input.task === undefined
          ? []
          : [
              {
                label: 'Tasks',
                value:
                  input.task === null
                    ? 'the same as the conversation'
                    : formatChoice(providers, input.task),
              },
            ]),
      ],
    }),
    apply: async (tx, input) => {
      const read = await modelsSettings.read(tx);

      const values: { conversation?: ModelsValues['task']; task?: ModelsValues['task'] } = {};

      for (const role of ['conversation', 'task'] as const) {
        const asked = input[role];

        if (asked === undefined) {
          continue;
        }

        if (asked === null) {
          values[role] = null;
          continue;
        }

        const picked = pickChoice(providers, asked);

        if ('kind' in picked) {
          return refuse(picked);
        }

        const kept = read.values[role];

        // The same choice again keeps its time, so it stops no request that is priced from it.
        const isSame =
          kept !== null &&
          Bun.deepEquals({ ...kept, changedAtMs: 0 }, { ...picked, changedAtMs: 0 });

        values[role] = isSame ? kept : { ...picked, changedAtMs: tx.nowMs };
      }

      await modelsSettings.change(tx, values);

      return done(null);
    },
  };
}

function describeChooseRefusal(refusal: ChooseRefusal): string {
  return match(refusal)
    .with({ kind: 'no-provider' }, (refused) => `This nixie has no provider ${refused.provider}.`)
    .with({ kind: 'no-model' }, (refused) => `${refused.name} offers no model ${refused.model}.`)
    .with(
      { kind: 'no-effort' },
      (refused) =>
        `${refused.model} has no effort ${refused.effort}. It takes ${refused.efforts.join(', ')}.`,
    )
    .exhaustive();
}

type ChoiceInput = z.infer<typeof choiceInput>;

function formatChoice<Profile>(
  providers: readonly Provider<Profile>[],
  choice: ChoiceInput,
): string {
  const provider = providers.find((candidate) => candidate.id === choice.provider);
  const model = provider?.models.find((candidate) => candidate.id === choice.model);

  return `${provider?.name ?? choice.provider} · ${model?.name ?? choice.model}`;
}

function pickChoice<Profile>(
  providers: readonly Provider<Profile>[],
  asked: ChoiceInput,
): Choice | ChooseRefusal {
  const provider = providers.find((candidate) => candidate.id === asked.provider);

  if (provider === undefined) {
    return { kind: 'no-provider', provider: asked.provider };
  }

  const model = provider.models.find((candidate) => candidate.id === asked.model);

  if (model === undefined) {
    return { kind: 'no-model', name: provider.name, model: asked.model };
  }

  const effort = asked.effort ?? model.efforts[0] ?? '';

  return model.efforts.includes(effort)
    ? { provider: provider.id, model: model.id, effort }
    : { kind: 'no-effort', model: model.name, effort, efforts: [...model.efforts] };
}
