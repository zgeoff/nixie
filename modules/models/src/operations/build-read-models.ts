import type { ModelChoice } from '@heynixie/agent';
import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { readChoices } from '../choices/read-choices.ts';
import { readChosenModel } from '../choices/read-chosen-model.ts';
import { READS_MODELS } from '../constants.ts';
import { readConnection } from '../providers/read-connection.ts';
import type { AskedFor, ModelsDeps, ModelsScope, OfferedModel, Provider } from '../types.ts';

const modelOutput = z.object({
  id: z.string(),
  name: z.string(),
  contextWindow: z.int(),
  efforts: z.array(z.string()).describe('The usual one first.'),
  prices: z
    .object({ input: z.number(), output: z.number() })
    .nullable()
    .describe('Dollars for each million tokens, or null when nixie knows no price.'),
  canPinUpstream: z.boolean(),
});

const providerOutput = z.object({
  id: z.string(),
  name: z.string(),
  state: z.enum(['connected', 'not-connected', 'ended', 'key-refused']),
  fingerprint: z.string().nullable().describe('Tells one key from another. It shows none of it.'),
  lastDay: z.string().nullable(),
  asks: z
    .string()
    .nullable()
    .describe('What to paste to connect it, or null when it takes no key here.'),
  models: z.array(modelOutput),
});

const choiceOutput = z.object({
  provider: z.string(),
  model: z.string(),
  effort: z.string(),
  cacheFor: z.enum(['minutes', 'hour']).optional(),
  upstream: z.string().optional(),
});

const waiting = z.string().nullable().describe('Why no request can go out now, or null.');
const roleOutput = z.object({ choice: choiceOutput.nullable(), waiting });

const taskModelOutput = z.object({
  choice: choiceOutput,
  about: z.string(),
  asksFirst: z.boolean(),
  waiting,
});

const readModelsOutput = z.object({
  providers: z.array(providerOutput),
  conversation: roleOutput,
  task: roleOutput.describe("With no choice, tasks run on the conversation's model."),
  small: roleOutput.nullable(),
  taskModels: z.record(z.string(), taskModelOutput),
  issues: z.array(z.string()).describe("Stored choices that nixie can't read, so it ignores them."),
});

const readModelsInput = z.strictObject({});

// Everything the page for models shows. It holds no key, and nothing a key could be read from.
export function buildReadModels<Profile>(
  deps: ModelsDeps<Profile>,
): Operation<ModelsScope, z.infer<typeof readModelsInput>, z.infer<typeof readModelsOutput>> {
  return {
    description:
      'Reads the model providers, how each stands, the models it offers, and what everything runs on.',
    input: readModelsInput,
    output: readModelsOutput,
    impact: () => READS_MODELS,
    describe: () => ({
      sentence: 'Read the model settings',
      fields: [],
      approvingChangesNothing: true,
    }),
    sources: () => [],
    apply: async (tx) => {
      const read = await readChoices(tx, deps);

      const choices = read.choices;

      const readWait = async (asked: AskedFor) => {
        const model = await readChosenModel(tx, deps, asked);

        return model?.kind === 'waiting' ? model.text : null;
      };

      const readRole = async (role: 'conversation' | 'task' | 'small') => ({
        choice: toChoiceOutput(choices[role]),
        waiting: await readWait({ role }),
      });

      const taskModels = [];

      for (const [name, model] of Object.entries(choices.taskModels)) {
        taskModels.push([
          name,
          { ...model, choice: { ...model.choice }, waiting: await readWait({ taskModel: name }) },
        ] as const);
      }

      return done({
        providers: await readProviders(tx, deps),
        conversation: await readRole('conversation'),
        task: await readRole('task'),
        small: choices.small === null ? null : await readRole('small'),
        taskModels: Object.fromEntries(taskModels),
        issues: read.issues.map((issue) => issue.message),
      });
    },
  };
}

function toChoiceOutput(choice: ModelChoice | null) {
  return choice === null ? null : { ...choice };
}

type ProviderOutput = z.infer<typeof providerOutput>;

async function readProviders<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
): Promise<ProviderOutput[]> {
  const shown: ProviderOutput[] = [];

  for (const provider of deps.providers) {
    const connection = await readConnection(tx, provider, deps.credentials);

    const isConnected = connection.row?.is_connected === 1;

    shown.push({
      id: provider.id,
      name: provider.name,
      state: connection.state,
      fingerprint: isConnected ? (connection.row?.fingerprint ?? null) : null,
      lastDay: isConnected ? (connection.row?.last_day ?? null) : null,
      asks: pickAsks(provider),
      models: provider.models.map(toModelOutput),
    });
  }

  // One that this release lacks stays by its ID until the user disconnects it.
  const gone = await tx.db
    .selectFrom('models_providers')
    .select(['provider', 'fingerprint', 'last_day'])
    .where('is_connected', '=', 1)
    .orderBy('provider')
    .execute();

  for (const row of gone) {
    if (!deps.providers.some((provider) => provider.id === row.provider)) {
      shown.push({
        id: row.provider,
        name: row.provider,
        state: 'not-connected',
        fingerprint: row.fingerprint,
        lastDay: row.last_day,
        asks: null,
        models: [],
      });
    }
  }

  return shown;
}

function pickAsks<Profile>(provider: Provider<Profile>): string | null {
  return provider.connect.kind === 'paste' ? provider.connect.asks : null;
}

function toModelOutput(model: OfferedModel): z.infer<typeof modelOutput> {
  return {
    id: model.id,
    name: model.name,
    contextWindow: model.contextWindow,
    efforts: [...model.efforts],
    prices: model.prices,
    canPinUpstream: model.canPinUpstream === true,
  };
}
