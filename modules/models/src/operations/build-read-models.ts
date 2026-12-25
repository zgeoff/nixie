import type { ModelChoice } from '@heynixie/agent';
import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { listOffered } from '../choices/list-offered.ts';
import type { ShownModel } from '../choices/list-offered.ts';
import { pickEffort } from '../choices/pick-effort.ts';
import { readChoices } from '../choices/read-choices.ts';
import type { ReadChoices } from '../choices/read-choices.ts';
import { readChosenModel } from '../choices/read-chosen-model.ts';
import { READS_MODELS } from '../constants.ts';
import { isKeepingCopies } from '../copies/is-keeping-copies.ts';
import type { CopiesKept } from '../copies/types.ts';
import { findCap } from '../providers/find-cap.ts';
import { findKeyWarning } from '../providers/find-key-warning.ts';
import { isPlainHTTP } from '../providers/is-plain-http.ts';
import { readConnection } from '../providers/read-connection.ts';
import { pickOverReason } from '../sign-in/pick-over-reason.ts';
import { readSignIn } from '../sign-in/read-sign-in.ts';
import type { AskedFor, ModelsDeps, ModelsScope, Provider, ProviderRow } from '../types.ts';

const rates = {
  input: z.number(),
  output: z.number(),
  cachedInput: z
    .number()
    .optional()
    .describe('The input rate when left out, as for the two below.'),
  cacheWrite: z.number().optional(),
  cacheWrite1h: z.number().optional(),
};

const pricesOutput = z.object({
  ...rates,
  longPrompt: z
    .object({ ...rates, overTokens: z.int() })
    .optional()
    .describe('The rates of a whole request once its prompt is longer.'),
});

const modelOutput = z.object({
  id: z.string(),
  name: z.string(),
  contextWindow: z.int(),
  efforts: z.array(z.string()).describe('The usual one first.'),
  prices: pricesOutput
    .nullable()
    .describe('Dollars for each million tokens, or null when nixie knows no price.'),
  canPinUpstream: z.boolean(),
  pictures: z
    .object({ count: z.int(), bytes: z.int() })
    .nullable()
    .optional()
    .describe("What it takes of pictures, null when it sees none. Left out, nixie's own limits."),
  canLoadTools: z.boolean().describe('Whether it can load a tool in mid-conversation.'),
  isYours: z.boolean().describe('Whether this is your own entry.'),
  isListed: z.boolean().describe("Whether nixie's list has it."),
});

const signInOutput = z.object({
  state: z.enum(['waiting', 'failed']),
  endsAtMs: z
    .int()
    .nullable()
    .describe('When the code runs out, or when nixie gives up on getting one.'),
  reason: z.string().nullable().describe('Why it failed, or what keeps it.'),
});

const shownSignIn = signInOutput.nullable();

const providerOutput = z.object({
  id: z.string(),
  name: z.string(),
  state: z.enum(['connected', 'not-connected', 'ended', 'key-refused']),
  connect: z
    .enum(['paste', 'code', 'none'])
    .describe('How you connect it: paste a key, type a code at the provider, or nothing to do.'),
  account: z.string().nullable().describe('Who signed in, for a sign-in with a code.'),
  signIn: shownSignIn.describe('The last sign-in with a code, until it is kept.'),
  isPlainHTTP: z.boolean().describe('Whether anyone on the network can read what goes there.'),
  fingerprint: z.string().nullable().describe('Tells one key from another. It shows none of it.'),
  lastDay: z.string().nullable(),
  warning: z.string().nullable().describe('What to say of a key that ends soon, or null.'),
  cap: z
    .enum(['billing', 'quota'])
    .nullable()
    .describe('billing when no credit is left, quota when your plan is used up, or null.'),
  asks: z
    .string()
    .nullable()
    .describe('What to paste to connect it, or null when it takes no key here.'),
  pricesFrom: z.string().nullable().describe('The day its prices were listed.'),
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
  contextWindows: z
    .object({ conversation: z.int().nullable(), task: z.int().nullable() })
    .describe('The most tokens that a request of each may hold, or null for all its model can.'),
  copies: z
    .object({ isOn: z.boolean(), untilMs: z.int().nullable() })
    .nullable()
    .describe('Whether nixie keeps a copy of each request, or null when it can keep none.'),
  issues: z.array(z.string()).describe("Stored choices that nixie can't read, so it ignores them."),
});

const readModelsInput = z.strictObject({});

// Everything the page for models shows. It holds no key, and nothing a key could be read from.
export function buildReadModels<Profile>(
  deps: ModelsDeps<Profile>,
  findBlock: (subjectID: string) => string | null,
  canKeepCopies: boolean,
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
        choice: choices[role] === null ? null : toRunningChoice(deps, read, choices[role]),
        waiting: await readWait({ role }),
      });

      const taskModels = [];

      for (const [name, model] of Object.entries(choices.taskModels)) {
        taskModels.push([
          name,
          {
            ...model,
            choice: toRunningChoice(deps, read, model.choice),
            waiting: await readWait({ taskModel: name }),
          },
        ] as const);
      }

      return done({
        providers: await readProviders(tx, deps, read, findBlock),
        conversation: await readRole('conversation'),
        task: await readRole('task'),
        small: choices.small === null ? null : await readRole('small'),
        taskModels: Object.fromEntries(taskModels),
        contextWindows: { ...read.contextWindows },
        copies: canKeepCopies ? toCopiesOutput(read.keepCopies, tx.nowMs) : null,
        issues: read.issues.map((issue) => issue.message),
      });
    },
  };
}

// The choice with the effort that it runs at, so the page sends back one that models.choose takes.
function toRunningChoice<Profile>(
  deps: Pick<ModelsDeps<Profile>, 'providers'>,
  read: Pick<ReadChoices, 'added'>,
  choice: ModelChoice,
): z.infer<typeof choiceOutput> {
  const provider = deps.providers.find((candidate) => candidate.id === choice.provider);
  const offered = provider === undefined ? [] : listOffered(provider, read.added);
  const model = offered.find((candidate) => candidate.id === choice.model);

  return { ...choice, effort: pickEffort(choice, model) };
}

type ProviderOutput = z.infer<typeof providerOutput>;

async function readProviders<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  read: Pick<ReadChoices, 'choices' | 'added'>,
  findBlock: (subjectID: string) => string | null,
): Promise<ProviderOutput[]> {
  const shown: ProviderOutput[] = [];

  for (const provider of deps.providers) {
    const connection = await readConnection(tx, provider, deps.credentials);

    const isConnected = connection.row?.is_connected === 1;

    shown.push({
      id: provider.id,
      name: provider.name,
      state: connection.state,
      connect: pickConnect(provider),
      account: await readAccount(tx, connection.row),
      signIn: await readShownSignIn(tx, provider.id, findBlock),
      isPlainHTTP: isPlainHTTP(provider.reaches.origin),
      fingerprint: isConnected ? (connection.row?.fingerprint ?? null) : null,
      lastDay: isConnected ? (connection.row?.last_day ?? null) : null,
      warning: findKeyWarning(
        {
          name: provider.name,
          state: connection.state,
          lastDay: connection.row?.last_day ?? null,
          warnDays: deps.warnDays,
        },
        tx.nowMs,
      ),
      cap: findCap(connection.row, read.choices)?.by ?? null,
      asks: pickAsks(provider),
      pricesFrom: provider.pricesFrom ?? null,
      models: listOffered(provider, read.added).map((model) => toModelOutput(provider, model)),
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
        connect: 'none',
        account: null,
        signIn: null,
        isPlainHTTP: false,
        fingerprint: row.fingerprint,
        lastDay: row.last_day,
        warning: null,
        cap: null,
        asks: null,
        pricesFrom: null,
        models: [],
      });
    }
  }

  return shown;
}

function pickConnect<Profile>(provider: Provider<Profile>): ProviderOutput['connect'] {
  return match(provider.connect.kind)
    .returnType<ProviderOutput['connect']>()
    .with('paste', 'code', (kind) => kind)
    .with('deployment', 'none', () => 'none')
    .exhaustive();
}

const accountPayload = z.object({ account: z.string().optional() });

async function readAccount(
  tx: ReadTx<ModelsScope>,
  row: ProviderRow | null,
): Promise<string | null> {
  if (row === null || row.account_event_id === null) {
    return null;
  }

  const opened = await tx.readPayload(row.account_event_id);

  return opened.kind === 'present' ? (accountPayload.parse(opened.payload).account ?? null) : null;
}

async function readShownSignIn(
  tx: ReadTx<ModelsScope>,
  provider: string,
  findBlock: (subjectID: string) => string | null,
): Promise<ProviderOutput['signIn']> {
  const signIn = await readSignIn(tx, provider);

  if (signIn === null) {
    return null;
  }

  return match(signIn)
    .returnType<ProviderOutput['signIn']>()
    .with({ state: P.union('asked', 'waiting') }, (live) =>
      live.endsAtMs > tx.nowMs
        ? { state: 'waiting', endsAtMs: live.endsAtMs, reason: findBlock(live.subjectID) }
        : { state: 'failed', endsAtMs: null, reason: pickOverReason(live.state) },
    )
    .with({ state: 'failed' }, (failed) => ({
      state: 'failed',
      endsAtMs: null,
      reason: failed.reason,
    }))
    .exhaustive();
}

function pickAsks<Profile>(provider: Provider<Profile>): string | null {
  return provider.connect.kind === 'paste' ? provider.connect.asks : null;
}

function toModelOutput(
  provider: Pick<Provider<never>, 'canPinUpstream'>,
  model: ShownModel,
): z.infer<typeof modelOutput> {
  return {
    id: model.id,
    name: model.name,
    contextWindow: model.contextWindow,
    efforts: [...model.efforts],
    prices: model.prices,
    canPinUpstream: provider.canPinUpstream === true,
    ...(model.pictures === undefined ? {} : { pictures: model.pictures }),
    canLoadTools: model.canLoadTools !== false,
    isYours: model.isYours,
    isListed: model.isListed,
  };
}

function toCopiesOutput(kept: CopiesKept, nowMs: number) {
  return isKeepingCopies(kept, nowMs)
    ? { isOn: true, untilMs: kept === null || kept === 'always' ? null : kept.untilMs }
    : { isOn: false, untilMs: null };
}
