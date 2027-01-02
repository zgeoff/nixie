import type { ModelChoice, ModelUsage } from '@heynixie/agent';
import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import type { PartReport, ReadWired, WiredTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { ACCOUNTS_PROJECTION } from './accounts/accounts-projection.ts';
import { TEXT_USES, buildProducts } from './accounts/build-products.ts';
import { createAccounts } from './accounts/create-accounts.ts';
import { importAccounts } from './accounts/import-accounts.ts';
import { quoteDrawing } from './accounts/quote-drawing.ts';
import { readGrantSites } from './accounts/read-grant-sites.ts';
import type { ActiveGrant, Media, Purpose } from './accounts/types.ts';
import { buildCatalogueWorker } from './catalogue/build-catalogue-worker.ts';
import { buildAgentModel } from './choices/build-agent-model.ts';
import type { AgentModelOptions } from './choices/build-agent-model.ts';
import { findAdded } from './choices/find-added.ts';
import { readAgentModelOptions } from './choices/read-agent-model-options.ts';
import { readChoices } from './choices/read-choices.ts';
import { readChosenModel } from './choices/read-chosen-model.ts';
import { runRecorder } from './choices/run-recorder.ts';
import { DEFAULT_WARN_DAYS, SIGN_IN_KINDS } from './constants.ts';
import { buildCopiesWorker } from './copies/build-copies-worker.ts';
import { buildInspectionResults } from './copies/build-inspection-results.ts';
import { INSPECTION_TOOLS } from './copies/constants.ts';
import { COPIES_PROJECTION } from './copies/copies-projection.ts';
import { createCopyPorts } from './copies/create-copy-ports.ts';
import type { RequestCopies } from './copies/create-request-copies.ts';
import type { ModelInspection } from './copies/types.ts';
import { buildChoose } from './operations/build-choose.ts';
import { buildConnect } from './operations/build-connect.ts';
import { buildDisconnect } from './operations/build-disconnect.ts';
import { buildInspectReply } from './operations/build-inspect-reply.ts';
import { buildInspectRequest } from './operations/build-inspect-request.ts';
import { buildKeepCopies } from './operations/build-keep-copies.ts';
import { buildList } from './operations/build-list.ts';
import { buildPermission } from './operations/build-permission.ts';
import { buildReadCopies } from './operations/build-read-copies.ts';
import { buildReadCopy } from './operations/build-read-copy.ts';
import { buildReadModels } from './operations/build-read-models.ts';
import { buildReadSignIn } from './operations/build-read-sign-in.ts';
import { buildReadWarning } from './operations/build-read-warning.ts';
import { buildReplace } from './operations/build-replace.ts';
import { buildSetModel } from './operations/build-set-model.ts';
import { buildCredentials } from './providers/build-credentials.ts';
import { createPlansWatch } from './providers/create-plans-watch.ts';
import { pickProviderIssues } from './providers/pick-provider-issues.ts';
import { PROVIDERS_PROJECTION } from './providers/providers-projection.ts';
import { readCheckedProviders } from './providers/read-checked-providers.ts';
import { writeKeyAccepted } from './providers/write-key-accepted.ts';
import { writeKeyRefused } from './providers/write-key-refused.ts';
import type { RefusedRequest } from './providers/write-key-refused.ts';
import { MODELS_MIGRATIONS } from './schema/models-migrations.ts';
import { addedModelSchema } from './settings/added-model-schema.ts';
import { modelsSettings } from './settings/models-settings.ts';
import { ATTEMPTS_PROJECTION } from './sign-in/attempts-projection.ts';
import { createSignInRunner } from './sign-in/create-sign-in-runner.ts';
import { SIGN_INS_PROJECTION } from './sign-in/sign-ins-projection.ts';
import type {
  AskedFor,
  FirstModel,
  ModelAgentTarget,
  ModelsDeps,
  ModelsTables,
  Provider,
  ReadAgentModelAccess,
} from './types.ts';

interface ListeningPrices {
  readonly dollarsPerSecond: number;
  readonly dollarsPerQuestion: number;
}

export interface ModelsOptions<Profile> {
  // Where models may run, in the order the page shows them.
  readonly providers: readonly Provider<Profile>[];
  readonly media?: Media;
  readonly readSelections?: NonNullable<ModelsDeps<Profile>['readSelections']>;
  readonly textUses?: readonly Pick<Purpose, 'id' | 'disclosure' | 'requires'>[];

  // What the distribution sets up. Left out, everything waits until the user chooses a model.
  readonly first?: FirstModel;

  // Left out, nixie keeps no copy of any request.
  readonly copies?: RequestCopies;

  // How many days before a key's last one the assistant hears of it. 3 when left out.
  readonly warnDays?: number;

  readonly readAgentModelAccess?: ReadAgentModelAccess;
}

// How a request ended, as the agent tells it.
interface EndedRequest extends RefusedRequest {
  readonly error: string | null;

  // What cut it off, when something did.
  readonly cutBy?: string;
}

// What ends a wait for a model: a provider that was connected, a choice, or a sign-in's own change.
const WAKES_ON = [
  'models.connection',
  'models.permission',
  'models.settings',
  'secrets.secret',
] as const;

const SIGN_IN_EVERY_MS = 60_000;
const SIGN_IN_BACK_OFF_MS = 5000;
const PLANS_EVERY_MS = 30_000;

// Which providers the user connected, and which model everything runs on. It names no provider and
// holds no address: the distribution lists the adapters that do.
export function createModels<Profile>(options: ModelsOptions<Profile>) {
  const providers = options.providers;

  invariant(
    new Set(providers.map((provider) => provider.id)).size === providers.length,
    'each provider has an ID of its own, which the choices and the keys go by',
  );

  const products = buildProducts(providers, options.media, options.textUses ?? TEXT_USES);

  const credentials = buildCredentials(products, (wired, ref, grantID, binding) =>
    readGrant(wired, ref, grantID, binding),
  );

  const deps = {
    ...(options.readSelections === undefined ? {} : { readSelections: options.readSelections }),
    products,
    providers,
    credentials,
    first: options.first ?? null,
    warnDays: options.warnDays ?? DEFAULT_WARN_DAYS,
  };

  const signInRunner = createSignInRunner(deps);
  const plansWatch = createPlansWatch(deps);
  const copies = options.copies ?? null;
  const copyFiles = files.use();

  const providerUses = Object.fromEntries(
    Object.entries(credentials).map(([id, use]) => [`provider:${id}`, use]),
  );

  const kit = defineFeature<ModelsTables>()({
    name: 'models',
    subjects: {
      connection: { shortIDPrefix: 'mcn', forget: 'never' },
      permission: { shortIDPrefix: 'mgr', forget: 'never' },
      import: { shortIDPrefix: 'mup', forget: 'never' },
      settings: { shortIDPrefix: 'mdl', forget: 'plain' },
      provider: { shortIDPrefix: 'prv', forget: 'never' },
      'sign-in': { shortIDPrefix: 'msi', forget: 'never' },

      // A forget of a message leaves each copy that quotes it. The user deletes the copies all at once.
      copy: { shortIDPrefix: 'cpy', forget: 'never' },
    },
    migrations: MODELS_MIGRATIONS,
    uses: { ...providerUses, ...(copies === null ? {} : { files: copyFiles }) },
  });

  const readGrant = kit.readPort(readGrantSites);
  const accounts = createAccounts(kit, deps);
  const copyPorts = copies === null ? null : createCopyPorts(kit, copies);

  const runSignIns = kit.worker({
    name: 'sign-in',
    everyMs: SIGN_IN_EVERY_MS,
    backOffMs: SIGN_IN_BACK_OFF_MS,
    wakesOn: { kinds: [SIGN_IN_KINDS.asked] },

    // It finishes what the user is doing on a page.
    runsWhileHeld: true,
    reaches: signInRunner.reaches,
    work: signInRunner.runSignIns,
  });

  const watchPlans = kit.worker({
    name: 'watch-plans',
    everyMs: PLANS_EVERY_MS,
    wakesOn: { subjectTypes: [...WAKES_ON] },

    // It only looks, and the page shows how the plans stand in a pause too.
    runsWhileHeld: true,
    work: plansWatch.readPlans,
  });

  const operations = {
    'models.read': kit.operation(buildReadModels(deps, signInRunner.findBlock, copies)),
    'models.read-sign-in': kit.operation(buildReadSignIn()),
    'models.connect': kit.operation(buildConnect(deps)),
    'models.allow': kit.operation(buildPermission(accounts, true)),
    'models.revoke': kit.operation(buildPermission(accounts, false)),
    'models.replace': kit.operation(buildReplace(deps)),
    'models.disconnect': kit.operation(buildDisconnect(deps, accounts)),
    'models.choose': kit.operation(buildChoose(deps)),
    'models.set-model': kit.operation(buildSetModel(deps)),
    'models.list': kit.operation(buildList(deps, options.readAgentModelAccess)),
    'models.context': kit.operation(buildReadWarning(deps)),
    'models.keep-copies': kit.operation(buildKeepCopies(copies)),
    'models.read-copies': kit.operation(buildReadCopies()),
  };

  const definition = {
    about: 'connect model providers, choose models and inspect kept model requests.',
    projections: [
      kit.projection(modelsSettings.projection),
      kit.projection(PROVIDERS_PROJECTION),
      kit.projection(ACCOUNTS_PROJECTION),
      kit.projection(ATTEMPTS_PROJECTION),
      kit.projection(SIGN_INS_PROJECTION),
      kit.projection(COPIES_PROJECTION),
    ],
    workers: [
      watchPlans,
      ...(products.some((product) =>
        product.purposes.some((purpose) => purpose.catalogue !== undefined),
      )
        ? [kit.worker(buildCatalogueWorker(deps))]
        : []),
      ...(signInRunner.hasCodes ? [runSignIns] : []),
      ...(copies === null ? [] : [buildCopiesWorker(kit, copies)]),
    ],
  };

  const readModel = kit.readPort(
    (
      tx,
      asked: AskedFor & { readonly purpose?: string; readonly inTurn?: ModelChoice | undefined },
    ) => readChosenModel(tx, deps, asked),
  );

  const listAgentModels = kit.readPort((tx, target: ModelAgentTarget) =>
    readAgentModelOptions(tx, deps, target, options.readAgentModelAccess),
  );

  // What a request cost in dollars, or null when nixie knows no price for its model.
  const findPrice = kit.readPort(
    async (
      tx,
      model: Pick<ModelChoice, 'provider' | 'model' | 'priceBasis'>,
      usage: ModelUsage,
    ): Promise<number | null> => {
      const provider = providers.find((candidate) => candidate.id === model.provider);

      if (model.priceBasis !== undefined) {
        const prices = addedModelSchema.shape.prices
          .unwrap()
          .nullable()
          .parse(JSON.parse(model.priceBasis));

        return prices === null
          ? null
          : (provider?.findPrice(model.model, usage, { prices }) ?? null);
      }

      const read = await readChoices(tx, deps);

      return provider?.findPrice(model.model, usage, findAdded(read.added, model)) ?? null;
    },
  );

  const writeRefusal = kit.port((tx, end: EndedRequest) => writeKeyRefused(tx, deps, end));
  const writeAccepted = kit.port(writeKeyAccepted);

  // For the write that ends a request, so what waits next reads the refusal, or that it is over.
  const noteRequestEnded = async (wired: WiredTx, end: EndedRequest): Promise<void> => {
    if (end.error === 'auth') {
      await writeRefusal(wired, end);
    }

    // No error and no cut is an answer, so the credential works.
    if (end.error === null && end.cutBy === undefined) {
      await writeAccepted(wired, end);
    }
  };

  const readChecked = kit.readPort((tx) => readCheckedProviders(tx, deps));

  // Says which provider only you can put right, and how each plan stands.
  const check = {
    part: 'models',
    weight: 'advice',
    check: async (_signal: AbortSignal, read: ReadWired): Promise<PartReport> => {
      const checked = await read((wired) => readChecked(wired));

      const report = pickProviderIssues(checked);

      if (!report.isReady) {
        return report;
      }

      const plans = plansWatch.getLine();

      return { isReady: true, ...(plans === null ? {} : { note: plans }) };
    },
    hasLooked: () => plansWatch.getLine() !== null,
  } as const;

  const readInModels = kit.readPort((tx) => Promise.resolve(tx));

  return {
    ...importAccounts(kit, deps),
    quoteListening: (seconds: number, prices: ListeningPrices) =>
      prices.dollarsPerQuestion + seconds * prices.dollarsPerSecond,
    quoteDrawing,
    noteCredentialRefusal: (wired: WiredTx, account: ActiveGrant) =>
      writeRefusal(wired, {
        ...account.route,
        provider: account.provider,
        startedSeq: account.connectedSeq,
        error: 'auth',
      }),
    quoteSpeech: (dollarsPerMinute: number | null) => dollarsPerMinute,
    noteRequestEnded,
    forPurpose: accounts.forPurpose,
    withInspection: (inspection: ModelInspection) => {
      const reply = buildInspectReply(inspection, copyPorts);
      const request = buildInspectRequest(inspection, copyPorts);

      return kit.feature({
        ...definition,
        operations: {
          ...operations,
          'models.read-copy': kit.operation(
            buildReadCopy(copyPorts, copyFiles, copies?.ownerActorID, inspection),
          ),
          'models.inspect-reply': kit.operation(reply.client),
          'models.inspect-request': kit.operation(request.client),
          [INSPECTION_TOOLS.reply.operation]: kit.operation(reply.tool),
          [INSPECTION_TOOLS.request.operation]: kit.operation(request.tool),
        },
      });
    },
    buildInspectionResults: (inspection: ModelInspection) =>
      buildInspectionResults(
        readInModels,
        buildInspectReply(inspection, copyPorts).lookup,
        buildInspectRequest(inspection, copyPorts).lookup,
      ),
    readModel,

    // All that the agent needs of this feature, in one value.
    buildAgentModel: (needs: AgentModelOptions) =>
      buildAgentModel<Profile>(
        {
          readModel,
          wakesOn: WAKES_ON,
          noteRequestEnded,
          runRecorder: kit.port(runRecorder),
          onRequestSent: copyPorts?.keepCopy ?? null,
        },
        needs,
      ),
    listAgentModels,
    findPrice,
    check,
    copies: copyPorts,
  };
}
