import type { ModelChoice } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { createAccounts } from '../accounts/create-accounts.ts';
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
  connectionID: z
    .string()
    .min(1)
    .optional()
    .describe('The account to use. An unbound choice waits for you to select one.'),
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
  small: choiceInput
    .nullable()
    .optional()
    .describe('The cheap model for small requests. null turns them off.'),
  agentModels: z
    .record(modelName, namedModelInput.nullable())
    .optional()
    .describe('Models that agents may choose, by name. null removes a name.'),
  contextWindows: z
    .strictObject({ conversation: mostTokens })
    .optional()
    .describe('Set how much text a chat request can hold.'),
});

const effortList = z.array(z.string());

const chooseRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unsupported') }),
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

const CHOICE_FIELDS = ['conversation', 'small', 'agentModels'] as const;

// Chooses what everything runs on. It takes a provider that isn't connected yet, and the role then
// waits for it.
export function buildChoose<Profile>(
  deps: ModelsDeps<Profile>,
  accounts: ReturnType<typeof createAccounts>,
): Operation<ModelsScope, ChooseInput, null, ChooseRefusal> {
  const readTargets = async (tx: ReadTx<ModelsScope>, input: ChooseInput) => {
    const choices = [
      { choice: input.conversation, purpose: 'conversation' },
      { choice: input.small, purpose: 'activity' },
      ...Object.values(input.agentModels ?? {}).map((named) => ({
        choice: named?.choice,
        purpose: 'conversation',
      })),
    ];

    const targets = [];

    for (const item of choices) {
      const choice = item.choice;

      if (choice?.connectionID === undefined) {
        continue;
      }

      const target = await accounts.describe(tx, {
        connectionID: choice.connectionID,
        purpose: item.purpose,
      });

      targets.push({
        ...target,
        connectionID: choice.connectionID,
        purpose: item.purpose,
        unsupported: target.providerID !== choice.provider || !target.isAvailable,
      });
    }

    return targets;
  };

  return {
    description:
      'Chooses the account and model for conversations, small requests or named agent models. Use it to change a choice without changing permission. Get the connectionID, provider and model from models_read. Fields you leave out stay as they are.',
    input: chooseInput,
    output: z.null(),
    refusal: chooseRefusal,
    describeRefusal: describeChooseRefusal,
    check: async (input, tx) => {
      const targets = await readTargets(tx, input);

      return targets.some((item) => item.unsupported)
        ? refuse({ kind: 'unsupported' } as const)
        : undefined;
    },
    impact: async (input, tx) => {
      const targets = await readTargets(tx, input);

      return { ...CHANGES_MODELS, uses: targets.flatMap((entry) => entry.uses) };
    },
    describe: async (input, tx) => {
      const targets = await readTargets(tx, input);

      const names = new Map(
        targets.map((item) => [
          item.connectionID,
          `${item.label} · ${item.origin ?? 'Unavailable'}`,
        ]),
      );

      return {
        sentence: 'Choose the models',
        fields: listChanges(deps.providers, input, names),
        basis: JSON.stringify(targets.map((item) => item.basis)),
      };
    },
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
    .with(
      { kind: 'unsupported' },
      () => 'Choose an account that supports this use at the selected provider.',
    )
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
  names: ReadonlyMap<string, string>,
): ShownField[] {
  const show = (label: string, choice: ChoiceInput | null | undefined, none: string) =>
    choice === undefined
      ? []
      : [{ label, value: choice === null ? none : formatChoice(providers, choice, names) }];

  return [
    ...show('Conversation', input.conversation, ''),
    ...show('Small requests', input.small, 'off'),
    ...Object.entries(input.agentModels ?? {}).flatMap(([name, model]) =>
      show(`Agent model ${name}`, model?.choice ?? null, 'removed'),
    ),
    ...showWindow('Window of the conversation', input.contextWindows?.conversation),
  ];
}

function formatChoice<Profile>(
  providers: readonly Provider<Profile>[],
  choice: ChoiceInput,
  names: ReadonlyMap<string, string>,
): string {
  const provider = providers.find((candidate) => candidate.id === choice.provider);
  const model = provider?.models.find((candidate) => candidate.id === choice.model);
  const effort = choice.effort === undefined ? '' : ` · ${choice.effort}`;

  return `${provider?.name ?? choice.provider} · ${model?.name ?? choice.model}${effort}${choice.connectionID === undefined ? '' : ` · ${names.get(choice.connectionID) ?? choice.connectionID}`}`;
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
    small: current.small,
  };

  for (const role of ['conversation', 'small'] as const) {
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

  const agentModels = mergeNamed(offers, current.agentModels, input.agentModels);

  if (agentModels.kind !== 'merged') {
    return agentModels;
  }

  return {
    kind: 'merged',
    choices: { ...roles, agentModels: agentModels.models },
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
    ...(asked.connectionID === undefined ? {} : { connectionID: asked.connectionID }),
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
  };
}
