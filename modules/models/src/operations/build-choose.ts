import type { ModelChoice } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { listOffered } from '../choices/list-offered.ts';
import { readChoices } from '../choices/read-choices.ts';
import { CHANGES_MODELS, MODEL_NAME_PATTERN } from '../constants.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import type {
  AddedEntry,
  Choices,
  ContextWindows,
  ModelsDeps,
  ModelsScope,
  NamedModel,
  Provider,
} from '../types.ts';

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

const namedModelInput = z.strictObject({
  choice: choiceInput,
  about: z.string().trim().min(1).describe('When to pick this model.'),
});

const modelName = z
  .string()
  .regex(MODEL_NAME_PATTERN, 'a name is a lowercase word, such as careful or deep-work');

const mostTokens = z
  .int()
  .positive()
  .nullable()
  .optional()
  .describe(
    'The most tokens that a request may hold, such as 300000, up to what its model can. null for all that its model can. Left out, it stays as it is.',
  );

const chooseInput = z.strictObject({
  conversation: choiceInput
    .optional()
    .describe('The model to use for chat. Leave it out to keep the current choice.'),
  task: choiceInput
    .nullable()
    .optional()
    .describe('null for the same model as the conversation. Left out, it stays as it is.'),
  small: choiceInput
    .nullable()
    .optional()
    .describe('The cheap model for small requests. null turns them off.'),
  taskModels: z
    .record(modelName, namedModelInput.nullable())
    .optional()
    .describe('Models that a task may run on, by name. null removes a name.'),
  agentModels: z
    .record(modelName, namedModelInput.nullable())
    .optional()
    .describe('Models that agents may choose, by name. null removes a name.'),
  contextWindows: z
    .strictObject({ conversation: mostTokens, task: mostTokens })
    .optional()
    .describe('Set how much text each request can hold in chat and tasks.'),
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

const CHOICE_FIELDS = ['conversation', 'task', 'small', 'taskModels', 'agentModels'] as const;

// Chooses what everything runs on. It takes a provider that isn't connected yet, and the role then
// waits for it.
export function buildChoose<Profile>(
  deps: ModelsDeps<Profile>,
): Operation<ModelsScope, ChooseInput, null, ChooseRefusal> {
  return {
    description:
      'Chooses the default conversation model, the model for small requests, and the models agents can choose. Use it to change model settings for this nixie. Fields you leave out stay as they are.',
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

      const merged = mergeChoices(
        { providers: deps.providers, added: read.added },
        read.choices,
        input,
      );

      if (merged.kind !== 'merged') {
        return refuse(merged);
      }

      // A window alone keeps nothing of what the deployment set up as a choice of the user's.
      const isChosen = CHOICE_FIELDS.some((field) => input[field] !== undefined);

      await modelsSettings.change(tx, {
        ...(isChosen ? { choices: merged.choices } : {}),
        ...(input.contextWindows === undefined
          ? {}
          : { contextWindows: mergeWindows(read.contextWindows, input.contextWindows) }),
      });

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
    ...Object.entries(input.agentModels ?? {}).flatMap(([name, model]) =>
      show(`Agent model ${name}`, model?.choice ?? null, 'removed'),
    ),
    ...showWindow('Window of the conversation', input.contextWindows?.conversation),
    ...showWindow('Window of tasks', input.contextWindows?.task),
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

function showWindow(label: string, tokens: number | null | undefined): ShownField[] {
  return tokens === undefined
    ? []
    : [{ label, value: tokens === null ? 'all that the model can hold' : `${tokens} tokens` }];
}

type Merged = { readonly kind: 'merged'; readonly choices: Choices } | ChooseRefusal;

// What a choice can name.
interface Offers<Profile> {
  readonly providers: readonly Provider<Profile>[];
  readonly added: readonly AddedEntry[];
}

function mergeChoices<Profile>(
  offers: Offers<Profile>,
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

    const picked = asked === null ? null : pickChoice(offers, asked);

    if (picked !== null && 'kind' in picked) {
      return picked;
    }

    roles[role] = picked;
  }

  const taskModels = mergeNamed(offers, current.taskModels, input.taskModels);

  if (taskModels.kind !== 'merged') {
    return taskModels;
  }

  const agentModels = mergeNamed(offers, current.agentModels, input.agentModels);

  if (agentModels.kind !== 'merged') {
    return agentModels;
  }

  return {
    kind: 'merged',
    choices: { ...roles, taskModels: taskModels.models, agentModels: agentModels.models },
  };
}

function pickChoice<Profile>(
  offers: Offers<Profile>,
  asked: ChoiceInput,
): ModelChoice | ChooseRefusal {
  const provider = offers.providers.find((candidate) => candidate.id === asked.provider);

  if (provider === undefined) {
    return { kind: 'no-provider', provider: asked.provider };
  }

  const offered = listOffered(provider, offers.added);
  const model = offered.find((candidate) => candidate.id === asked.model);

  if (model === undefined) {
    return { kind: 'no-model', name: provider.name, model: asked.model };
  }

  const effort = asked.effort ?? model.efforts[0] ?? '';

  if (!model.efforts.includes(effort)) {
    return { kind: 'no-effort', model: model.name, effort, efforts: [...model.efforts] };
  }

  if (asked.upstream !== undefined && provider.canPinUpstream !== true) {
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

function mergeNamed<Profile>(
  offers: Offers<Profile>,
  current: Readonly<Record<string, NamedModel>>,
  input: ChooseInput['agentModels'],
):
  | { readonly kind: 'merged'; readonly models: Readonly<Record<string, NamedModel>> }
  | ChooseRefusal {
  const models = new Map(Object.entries(current));

  for (const [name, asked] of Object.entries(input ?? {})) {
    if (asked === null) {
      models.delete(name);
      continue;
    }

    const choice = pickChoice(offers, asked.choice);

    if ('kind' in choice) {
      return choice;
    }

    models.set(name, { choice, about: asked.about });
  }

  return { kind: 'merged', models: Object.fromEntries(models) };
}

function mergeWindows(
  current: ContextWindows,
  input: NonNullable<ChooseInput['contextWindows']>,
): ContextWindows {
  return {
    conversation: input.conversation === undefined ? current.conversation : input.conversation,
    task: input.task === undefined ? current.task : input.task,
  };
}
