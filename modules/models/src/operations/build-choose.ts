import type { ModelChoice } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { readChoices } from '../choices/read-choices.ts';
import { CHANGES_MODELS, TASK_MODEL_NAME_PATTERN } from '../constants.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import type { Choices, ModelsDeps, ModelsScope, Provider, TaskModel } from '../types.ts';

const choiceInput = z.strictObject({
  provider: z.string().describe("The provider's ID, as models.read gives it."),
  model: z.string().describe("The model's ID, as models.read gives it."),
  effort: z.string().optional().describe("The model's usual effort when left out."),
  cacheFor: z
    .enum(['minutes', 'hour'])
    .optional()
    .describe('How long the provider keeps the prompt cache. Minutes when left out.'),
  upstream: z
    .string()
    .min(1)
    .optional()
    .describe('The one provider behind this one that may answer, where the model can be pinned.'),
});

const taskModelInput = z.strictObject({
  choice: choiceInput,
  about: z.string().trim().min(1).describe('When to pick it for a task.'),
  asksFirst: z.boolean().optional().describe('Whether starting a task on it asks you.'),
});

const taskModelName = z
  .string()
  .regex(TASK_MODEL_NAME_PATTERN, 'a name is a lowercase word, such as careful or deep-work');

const chooseInput = z.strictObject({
  conversation: choiceInput.optional(),
  task: choiceInput
    .nullable()
    .optional()
    .describe('null for the same model as the conversation. Left out, it stays as it is.'),
  small: choiceInput
    .nullable()
    .optional()
    .describe('The cheap model for small requests. null turns them off.'),
  taskModels: z
    .record(taskModelName, taskModelInput.nullable())
    .optional()
    .describe('Models that a task may run on, by name. null removes a name.'),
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
  z.object({ kind: z.literal('no-upstream'), model: z.string() }),
]);

type ChooseInput = z.infer<typeof chooseInput>;

type ChooseRefusal = z.infer<typeof chooseRefusal>;

// Chooses what everything runs on. It takes a provider that isn't connected yet, and the role then
// waits for it.
export function buildChoose<Profile>(
  deps: ModelsDeps<Profile>,
): Operation<ModelsScope, ChooseInput, null, ChooseRefusal> {
  return {
    description:
      'Chooses the models that the conversation, tasks and small requests run on. What is left out stays as it is.',
    input: chooseInput,
    output: z.null(),
    refusal: chooseRefusal,
    describeRefusal: describeChooseRefusal,
    impact: () => CHANGES_MODELS,
    describe: (input) => ({
      sentence: 'Choose the models',
      fields: listChanges(deps.providers, input),
    }),
    apply: async (tx, input) => {
      const read = await readChoices(tx, deps);

      const merged = mergeChoices(deps.providers, read.choices, input);

      if (merged.kind !== 'merged') {
        return refuse(merged);
      }

      await modelsSettings.change(tx, { choices: merged.choices });

      return done(null);
    },
  };
}

function describeChooseRefusal(refusal: ChooseRefusal): string {
  return match(refusal)
    .with({ kind: 'no-provider' }, (refused) => `This nixie has no provider ${refused.provider}.`)
    .with({ kind: 'no-model' }, (refused) => `${refused.name} doesn't offer ${refused.model}.`)
    .with(
      { kind: 'no-effort' },
      (refused) =>
        `${refused.model} has no effort ${refused.effort}. It takes ${refused.efforts.join(', ')}.`,
    )
    .with(
      { kind: 'no-upstream' },
      (refused) => `${refused.model} can't be pinned to one provider behind this one.`,
    )
    .exhaustive();
}

interface ShownField {
  readonly label: string;
  readonly value: string;
}

type ChoiceInput = z.infer<typeof choiceInput>;

function listChanges<Profile>(
  providers: readonly Provider<Profile>[],
  input: ChooseInput,
): ShownField[] {
  const show = (label: string, choice: ChoiceInput | null | undefined, none: string) =>
    choice === undefined
      ? []
      : [{ label, value: choice === null ? none : formatChoice(providers, choice) }];

  return [
    ...show('Conversation', input.conversation, ''),
    ...show('Tasks', input.task, 'the same as the conversation'),
    ...show('Small requests', input.small, 'off'),
    ...Object.entries(input.taskModels ?? {}).flatMap(([name, model]) =>
      show(`Tasks on ${name}`, model?.choice ?? null, 'removed'),
    ),
  ];
}

function formatChoice<Profile>(
  providers: readonly Provider<Profile>[],
  choice: ChoiceInput,
): string {
  const provider = providers.find((candidate) => candidate.id === choice.provider);
  const model = provider?.models.find((candidate) => candidate.id === choice.model);
  const effort = choice.effort === undefined ? '' : ` · ${choice.effort}`;

  return `${provider?.name ?? choice.provider} · ${model?.name ?? choice.model}${effort}`;
}

type Merged = { readonly kind: 'merged'; readonly choices: Choices } | ChooseRefusal;

function mergeChoices<Profile>(
  providers: readonly Provider<Profile>[],
  current: Choices,
  input: ChooseInput,
): Merged {
  const roles = {
    conversation: current.conversation,
    task: current.task,
    small: current.small,
  };

  for (const role of ['conversation', 'task', 'small'] as const) {
    const asked = input[role];

    if (asked === undefined) {
      continue;
    }

    const picked = asked === null ? null : pickChoice(providers, asked);

    if (picked !== null && 'kind' in picked) {
      return picked;
    }

    roles[role] = picked;
  }

  const taskModels = new Map<string, TaskModel>(Object.entries(current.taskModels));

  for (const [name, asked] of Object.entries(input.taskModels ?? {})) {
    if (asked === null) {
      taskModels.delete(name);
      continue;
    }

    const choice = pickChoice(providers, asked.choice);

    if ('kind' in choice) {
      return choice;
    }

    taskModels.set(name, { choice, about: asked.about, asksFirst: asked.asksFirst ?? false });
  }

  return { kind: 'merged', choices: { ...roles, taskModels: Object.fromEntries(taskModels) } };
}

function pickChoice<Profile>(
  providers: readonly Provider<Profile>[],
  asked: ChoiceInput,
): ModelChoice | ChooseRefusal {
  const provider = providers.find((candidate) => candidate.id === asked.provider);

  if (provider === undefined) {
    return { kind: 'no-provider', provider: asked.provider };
  }

  const model = provider.models.find((candidate) => candidate.id === asked.model);

  if (model === undefined) {
    return { kind: 'no-model', name: provider.name, model: asked.model };
  }

  const effort = asked.effort ?? model.efforts[0] ?? '';

  if (!model.efforts.includes(effort)) {
    return { kind: 'no-effort', model: model.name, effort, efforts: [...model.efforts] };
  }

  if (asked.upstream !== undefined && model.canPinUpstream !== true) {
    return { kind: 'no-upstream', model: model.name };
  }

  return {
    provider: provider.id,
    model: model.id,
    effort,
    ...(asked.cacheFor === undefined ? {} : { cacheFor: asked.cacheFor }),
    ...(asked.upstream === undefined ? {} : { upstream: asked.upstream }),
  };
}
