import type { ModelChoice, ModelUsage } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { buildAgentModel } from './choices/build-agent-model.ts';
import type { AgentModelOptions } from './choices/build-agent-model.ts';
import { findAdded } from './choices/find-added.ts';
import { listOffered } from './choices/list-offered.ts';
import { pickAskedChoice } from './choices/pick-asked-choice.ts';
import { readChoices } from './choices/read-choices.ts';
import { readChosenModel } from './choices/read-chosen-model.ts';
import { runRecorder } from './choices/run-recorder.ts';
import { DEFAULT_WARN_DAYS, SIGN_IN_KINDS } from './constants.ts';
import { buildCopiesWorker } from './copies/build-copies-worker.ts';
import { COPIES_PROJECTION } from './copies/copies-projection.ts';
import { createCopyPorts } from './copies/create-copy-ports.ts';
import type { RequestCopies } from './copies/create-request-copies.ts';
import { buildChoose } from './operations/build-choose.ts';
import { buildConnect } from './operations/build-connect.ts';
import { buildDisconnect } from './operations/build-disconnect.ts';
import { buildKeepCopies } from './operations/build-keep-copies.ts';
import { buildListForTasks } from './operations/build-list-for-tasks.ts';
import { buildReadCopies } from './operations/build-read-copies.ts';
import { buildReadCopy } from './operations/build-read-copy.ts';
import { buildReadModels } from './operations/build-read-models.ts';
import { buildReadSignIn } from './operations/build-read-sign-in.ts';
import { buildReadWarning } from './operations/build-read-warning.ts';
import { buildSetModel } from './operations/build-set-model.ts';
import { buildCredentials } from './providers/build-credentials.ts';
import { createKeyTaker } from './providers/create-key-taker.ts';
import { PROVIDERS_PROJECTION } from './providers/providers-projection.ts';
import { readWaitingProviders } from './providers/read-waiting-providers.ts';
import { writeRequestEnded } from './providers/write-request-ended.ts';
import type { EndedRequest } from './providers/write-request-ended.ts';
import { MODELS_MIGRATIONS } from './schema/models-migrations.ts';
import { modelsSettings } from './settings/models-settings.ts';
import { createSignInRunner } from './sign-in/create-sign-in-runner.ts';
import { SIGN_INS_PROJECTION } from './sign-in/sign-ins-projection.ts';
import type { AddedEntry, AskedFor, FirstModel, ModelsTables, Provider } from './types.ts';

export interface ModelsOptions<Profile> {
  // Where models may run, in the order the page shows them.
  readonly providers: readonly Provider<Profile>[];

  // What the deployment sets up. Left out, everything waits until the user chooses a model.
  readonly first?: FirstModel;

  // Left out, nixie keeps no copy of any request.
  readonly copies?: RequestCopies;

  // How many days before a key's last one the user hears of it. 14 when left out.
  readonly warnDays?: number;
}

const TAKE_KEY_EVERY_MS = 60_000;
const TAKE_KEY_BACK_OFF_MS = 5000;
const SIGN_IN_EVERY_MS = 60_000;
const SIGN_IN_BACK_OFF_MS = 5000;

// Which providers the user connected, and which model everything runs on. It names no provider and
// holds no address: the distribution lists the adapters that do.
export function createModels<Profile>(options: ModelsOptions<Profile>) {
  const providers = options.providers;

  invariant(
    new Set(providers.map((provider) => provider.id)).size === providers.length,
    'each provider has an ID of its own, which the choices and the keys go by',
  );

  const credentials = buildCredentials(providers);

  const deps = {
    providers,
    credentials,
    first: options.first ?? null,
    warnDays: options.warnDays ?? DEFAULT_WARN_DAYS,
  };

  const keyTaker = createKeyTaker(deps);
  const signInRunner = createSignInRunner(deps);
  const copies = options.copies ?? null;

  const kit = defineFeature<ModelsTables>()({
    name: 'models',
    subjects: {
      settings: { shortIDPrefix: 'mdl', forget: 'plain' },
      provider: { shortIDPrefix: 'prv', forget: 'never' },
      'sign-in': { shortIDPrefix: 'msi', forget: 'never' },

      // A copy goes with what it quotes, and never takes that with it.
      copy: { shortIDPrefix: 'cpy', forget: 'never' },
    },
    migrations: MODELS_MIGRATIONS,
    uses: credentials,
  });

  const takeKey = kit.worker({
    name: 'take-key',
    everyMs: TAKE_KEY_EVERY_MS,
    backOffMs: TAKE_KEY_BACK_OFF_MS,

    // It acts for nobody, and a turn of the user's own may wait for the key.
    runsWhileHeld: true,
    work: keyTaker.takeKeys,
  });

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

  const feature = kit.feature({
    operations: {
      'models.read': kit.operation(buildReadModels(deps, signInRunner.findBlock, copies !== null)),
      'models.read-sign-in': kit.operation(buildReadSignIn()),
      'models.connect': kit.operation(buildConnect(deps)),
      'models.disconnect': kit.operation(buildDisconnect(deps)),
      'models.choose': kit.operation(buildChoose(deps)),
      'models.set-model': kit.operation(buildSetModel(deps)),
      'models.list-for-tasks': kit.operation(buildListForTasks(deps)),
      'models.context': kit.operation(buildReadWarning(deps)),
      'models.keep-copies': kit.operation(buildKeepCopies(copies)),
      'models.read-copies': kit.operation(buildReadCopies()),
      'models.read-copy': kit.operation(buildReadCopy()),
    },
    projections: [
      kit.projection(modelsSettings.projection),
      kit.projection(PROVIDERS_PROJECTION),
      kit.projection(SIGN_INS_PROJECTION),
      kit.projection(COPIES_PROJECTION),
    ],
    workers: [
      ...(keyTaker.hasSources ? [takeKey] : []),
      ...(signInRunner.hasCodes ? [runSignIns] : []),
      ...(copies === null ? [] : [buildCopiesWorker(kit, copies)]),
    ],
  });

  const readModel = kit.readPort(
    (tx, asked: AskedFor & { readonly inTurn?: ModelChoice | undefined }) =>
      readChosenModel(tx, deps, asked),
  );

  // It asks nothing of the connection, so a task with a dollar limit waits for its provider.
  const hasPrices = kit.readPort(async (tx, asked: AskedFor): Promise<boolean> => {
    const read = await readChoices(tx, deps);

    const picked = pickAskedChoice(read.choices, asked);

    return picked.kind === 'chosen' && hasPrice(deps.providers, read.added, picked.choice);
  });

  const listTaskModels = kit.readPort(async (tx) => {
    const read = await readChoices(tx, deps);

    return Object.entries(read.choices.taskModels).map(([name, model]) => ({
      name,
      about: model.about,
      asksFirst: model.asksFirst,
      isPriced: hasPrice(deps.providers, read.added, model.choice),
    }));
  });

  // What a request cost in dollars, or null when nixie knows no price for its model.
  const findPrice = kit.readPort(
    async (
      tx,
      model: Pick<ModelChoice, 'provider' | 'model'>,
      usage: ModelUsage,
    ): Promise<number | null> => {
      const read = await readChoices(tx, deps);

      const provider = providers.find((candidate) => candidate.id === model.provider);

      return provider?.findPrice(model.model, usage, findAdded(read.added, model)) ?? null;
    },
  );

  // What needs the user, for whatever tells them. It wakes on a sign-in that ended too.
  const readWaiting = {
    wakesOn: ['models.provider', 'models.settings', 'secrets.secret'],
    read: kit.readPort((tx) => readWaitingProviders(tx, deps)),
  } as const;

  // For the write that ends a request, so what waits next reads what it told of the provider.
  const noteRequestEnded = kit.port((tx, end: EndedRequest) => writeRequestEnded(tx, deps, end));

  // Tells the user of a key file that is gone. nixie goes on with the key it has.
  const check = {
    part: 'models',
    weight: 'advice',
    check: async () => {
      const reason = await keyTaker.checkFiles();

      return reason === null ? { isReady: true as const } : { isReady: false as const, reason };
    },
  } as const;

  // null when nixie keeps no copies.
  const copyPorts = copies === null ? null : createCopyPorts(kit, copies);

  return {
    feature,
    readModel,

    // All that the agent needs of this feature, in one value.
    buildAgentModel: (needs: AgentModelOptions) =>
      buildAgentModel<Profile>(
        {
          readModel,
          wakesOn: readWaiting.wakesOn,
          noteRequestEnded,
          runRecorder: kit.port(runRecorder),
          onRequestSent: copyPorts?.keepCopy ?? null,
        },
        needs,
      ),
    hasPrices,
    listTaskModels,
    findPrice,
    noteRequestEnded,
    readWaiting,
    check,
    copies: copyPorts,
  };
}

function hasPrice<Profile>(
  providers: readonly Provider<Profile>[],
  added: readonly AddedEntry[],
  choice: ModelChoice,
): boolean {
  const provider = providers.find((candidate) => candidate.id === choice.provider);
  const offered = provider === undefined ? [] : listOffered(provider, added);
  const model = offered.find((candidate) => candidate.id === choice.model);

  return model !== undefined && model.prices !== null;
}
