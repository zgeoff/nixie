import type { ModelChoice } from '@heynixie/agent';
import { done } from '@heynixie/kernel';
import type { Operation, ReadTx, WiredRead } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { isInstalled } from '../accounts/is-installed.ts';
import { readHasApproval } from '../accounts/read-has-approval.ts';
import { readLabel } from '../accounts/read-label.ts';
import { readSelections } from '../accounts/read-selections.ts';
import type { AccountRow } from '../accounts/types.ts';
import { readCatalogues } from '../catalogue/read-catalogues.ts';
import { listOffered } from '../choices/list-offered.ts';
import type { ShownModel } from '../choices/list-offered.ts';
import { pickEffort } from '../choices/pick-effort.ts';
import { readChoices } from '../choices/read-choices.ts';
import type { ReadChoices } from '../choices/read-choices.ts';
import { readChosenModel } from '../choices/read-chosen-model.ts';
import { READS_MODELS } from '../constants.ts';
import type { RequestCopies } from '../copies/create-request-copies.ts';
import { isKeepingCopies } from '../copies/is-keeping-copies.ts';
import type { CopiesKept } from '../copies/types.ts';
import { isPlainHTTP } from '../providers/is-plain-http.ts';
import { parseConnectedPayload } from '../providers/parse-connected-payload.ts';
import { readConnection } from '../providers/read-connection.ts';
import { pickOverReason } from '../sign-in/pick-over-reason.ts';
import { readSignIn } from '../sign-in/read-sign-in.ts';
import type { AskedFor, ModelsDeps, ModelsScope, Provider } from '../types.ts';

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
  isYours: z.boolean().describe('Whether you typed it in.'),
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

const shownCatalogue = z.object({
  purpose: z.string(),
  isStale: z.boolean(),
  models: z.array(z.string()),
});

const selectionRate = z.object({ unit: z.string(), dollars: z.number().nullable() });

const selectionOutput = z.object({
  name: z.string(),
  model: z.string(),
  purpose: z.string(),
  rates: z.array(selectionRate),
});

const connectionOutput = z.object({
  choices: z.array(selectionOutput),
  catalogues: z.array(shownCatalogue),
  connectionID: z.string(),
  label: z.string(),
  provider: z.string(),
  revision: z.int(),
  state: z.enum(['connected', 'not-connected', 'ended', 'key-refused']),
  account: z.string().nullable(),
  signIn: shownSignIn,
  fingerprint: z.string().nullable(),
  lastDay: z.string().nullable(),
  permissions: z.array(z.string()),
});

const purposeOutput = z.object({
  models: z.array(z.string()),
  id: z.string(),
  disclosure: z.string(),
  origin: z.string(),
  allowOperation: z.string(),
});

const providerOutput = z.object({
  id: z.string(),
  name: z.string(),
  connect: z.enum(['paste', 'code', 'none']),
  isPlainHTTP: z.boolean(),
  asks: z.string().nullable(),
  credentialName: z
    .string()
    .nullable()
    .describe("The provider's own word for what to paste, or null when it takes nothing pasted."),
  pricesFrom: z.string().nullable(),
  models: z.array(modelOutput),
  purposes: z.array(purposeOutput),
});

const choiceOutput = z.object({
  connectionID: z.string().optional(),
  provider: z.string(),
  model: z.string(),
  effort: z.string(),
  cacheFor: z.enum(['minutes', 'hour']).optional(),
  upstream: z.string().optional(),
});

const waiting = z.string().nullable().describe('Why no request can go out now, or null.');
const roleOutput = z.object({ choice: choiceOutput.nullable(), waiting });

const namedModelOutput = z.object({
  choice: choiceOutput,
  about: z.string(),
  waiting,
});

const readModelsOutput = z.object({
  providers: z.array(providerOutput),
  connections: z.array(connectionOutput),
  conversation: roleOutput,
  small: roleOutput.nullable(),
  agentModels: z.record(z.string(), namedModelOutput),
  contextWindows: z
    .object({ conversation: z.int().nullable() })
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
  copies: Pick<RequestCopies, 'startsOn'> | null,
): Operation<ModelsScope, z.infer<typeof readModelsInput>, z.infer<typeof readModelsOutput>> {
  return {
    description:
      'Lists providers, account IDs and status, permitted uses, model choices and prices. Use it to find a connectionID and check what each use sends before you change access. Each purpose lists its allowOperation. Choosing a model alone grants no permission.',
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

      const readRole = async (role: 'conversation' | 'small') => ({
        choice: choices[role] === null ? null : toRunningChoice(deps, read, choices[role]),
        waiting: await readWait({ role }),
      });

      const readNamedModels = async () => {
        const entries = [];

        for (const [name, model] of Object.entries(choices.agentModels)) {
          entries.push([
            name,
            {
              ...model,
              choice: toRunningChoice(deps, read, model.choice),
              waiting: await readWait({ agentModel: name }),
            },
          ] as const);
        }

        return Object.fromEntries(entries);
      };

      return done({
        providers: listProviders(deps, read, tx.wired),
        connections: await readConnections(tx, deps, findBlock),
        conversation: await readRole('conversation'),
        small: choices.small === null ? null : await readRole('small'),
        agentModels: await readNamedModels(),
        contextWindows: { ...read.contextWindows },
        copies: copies === null ? null : toCopiesOutput(read.keepCopies, copies.startsOn, tx.nowMs),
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

function listProviders<Profile>(
  deps: ModelsDeps<Profile>,
  read: Pick<ReadChoices, 'added'>,
  wired: WiredRead,
): ProviderOutput[] {
  return deps.products
    .filter(
      (product) =>
        product.connect.kind === 'none' || product.purposes.some((use) => isInstalled(wired, use)),
    )
    .map((product) => {
      const provider = deps.providers.find((candidate) => candidate.id === product.id);

      return {
        id: product.id,
        name: product.name,
        connect: product.connect.kind,
        isPlainHTTP: provider !== undefined && isPlainHTTP(provider.reaches.origin),
        asks: product.connect.kind === 'paste' ? product.connect.asks : null,
        credentialName: product.connect.kind === 'paste' ? product.connect.credentialName : null,
        pricesFrom: provider?.pricesFrom ?? null,
        models:
          provider === undefined
            ? []
            : listOffered(provider, read.added).map((model) => toModelOutput(provider, model)),
        purposes: product.purposes
          .filter((use) => isInstalled(wired, use))
          .map((use) => ({
            models: [...(use.models ?? [])],
            id: use.id,
            origin: use.origin,
            disclosure: use.disclosure,
            allowOperation: use.allowOperation ?? 'models.allow',
          })),
      };
    });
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
  };
}

async function readConnections<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  findBlock: (subjectID: string) => string | null,
) {
  const accounts = await tx.db
    .selectFrom('models_connections')
    .selectAll()
    .where('retired', '=', 0)
    .orderBy('created_seq')
    .execute();

  const shown = [];

  const selected = await readSelections(tx, deps);

  for (const row of accounts) {
    const connectionID = row.connection_id;

    const connection = await readConnection(tx, connectionID, deps.credentials);
    const catalogues = await readCatalogues(tx, { connectionID });

    const grants = await tx.db
      .selectFrom('models_grants')
      .selectAll()
      .where('connection_id', '=', connectionID)
      .orderBy('purpose')
      .execute();

    const product = deps.products.find((candidate) => candidate.id === row.provider);
    const permissions: string[] = [];

    for (const grant of grants) {
      const use = product?.purposes.find((item) => item.id === grant.purpose);

      if (use === undefined || !isInstalled(tx.wired, use)) {
        continue;
      }

      const approved = await readHasApproval(tx, grant, use);

      if (approved) {
        permissions.push(grant.purpose);
      }
    }

    shown.push({
      choices: selected
        .filter((choice) => choice.connectionID === connectionID)
        .map((choice) => ({
          name: choice.name,
          purpose: choice.purpose,
          model: choice.model,
          rates: [...choice.rates],
        })),
      connectionID,
      provider: row.provider,
      revision: row.revision,
      label: await readLabel(tx, row),
      state: connection.state,
      account: await readAccount(tx, row),
      signIn: await readShownSignIn(tx, connectionID, findBlock),
      fingerprint: row.fingerprint,
      lastDay: row.last_day,
      permissions,
      catalogues: catalogues
        .filter((one) => permissions.includes(one.purpose) && one.hasResult)
        .map((one) => ({
          purpose: one.purpose,
          isStale: one.isStale,
          models: one.models.map((item) => item.model),
        })),
    });
  }

  return shown;
}

async function readAccount(
  tx: ReadTx<ModelsScope>,
  row: AccountRow | null,
): Promise<string | null> {
  if (row === null || row.account_event_id === null) {
    return null;
  }

  const opened = await tx.readPayload(row.account_event_id);

  return opened.kind === 'present' ? (parseConnectedPayload(opened.payload).account ?? null) : null;
}

async function readShownSignIn(
  tx: ReadTx<ModelsScope>,
  connectionID: string,
  findBlock: (subjectID: string) => string | null,
): Promise<z.infer<typeof shownSignIn>> {
  const signIn = await readSignIn(tx, connectionID);

  if (signIn === null) {
    return null;
  }

  return match(signIn)
    .returnType<z.infer<typeof shownSignIn>>()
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

function toCopiesOutput(kept: CopiesKept, startsOn: boolean, nowMs: number) {
  const isOn = isKeepingCopies(kept, startsOn, nowMs);

  return { isOn, untilMs: isOn && isRecord(kept) ? kept.untilMs : null };
}
