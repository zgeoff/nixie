import type { ModelChoice, ModelUsage } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import type { WiredRead, WiredTx } from '@heynixie/kernel';
import { pickAskedChoice } from './choices/pick-asked-choice.ts';
import { readChoices } from './choices/read-choices.ts';
import { readChosenModel } from './choices/read-chosen-model.ts';
import { buildChoose } from './operations/build-choose.ts';
import { buildConnect } from './operations/build-connect.ts';
import { buildDisconnect } from './operations/build-disconnect.ts';
import { buildReadModels } from './operations/build-read-models.ts';
import { buildCredentials } from './providers/build-credentials.ts';
import { createKeyTaker } from './providers/create-key-taker.ts';
import { PROVIDERS_PROJECTION } from './providers/providers-projection.ts';
import { writeKeyRefused } from './providers/write-key-refused.ts';
import { MODELS_MIGRATIONS } from './schema/models-migrations.ts';
import { modelsSettings } from './settings/models-settings.ts';
import type { AskedFor, FirstModel, ModelsTables, Provider } from './types.ts';

export interface ModelsOptions<Profile> {
  // Where models may run, in the order the page shows them.
  readonly providers: readonly Provider<Profile>[];

  // What the deployment sets up. Left out, everything waits until the user chooses a model.
  readonly first?: FirstModel;
}

// How a request ended, as the agent tells it.
interface EndedRequest {
  readonly provider: string;
  readonly startedSeq: number;
  readonly error: string | null;
}

const TAKE_KEY_EVERY_MS = 60_000;
const TAKE_KEY_BACK_OFF_MS = 5000;

// Which providers the user connected, and which model everything runs on. It names no provider and
// holds no address: the distribution lists the adapters that do.
export function createModels<Profile>(options: ModelsOptions<Profile>) {
  const providers = options.providers;
  const credentials = buildCredentials(providers);
  const deps = { providers, credentials, first: options.first ?? null };
  const keyTaker = createKeyTaker(deps);

  const kit = defineFeature<ModelsTables>()({
    name: 'models',
    subjects: {
      settings: { shortIDPrefix: 'mdl' },
      provider: { shortIDPrefix: 'prv', neverForgotten: true },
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

  const feature = kit.feature({
    operations: {
      'models.read': kit.operation(buildReadModels(deps)),
      'models.connect': kit.operation(buildConnect(deps)),
      'models.disconnect': kit.operation(buildDisconnect(deps)),
      'models.choose': kit.operation(buildChoose(deps)),
    },
    projections: [kit.projection(modelsSettings.projection), kit.projection(PROVIDERS_PROJECTION)],
    workers: keyTaker.hasSources ? [takeKey] : [],
  });

  const readModel = kit.readPort(
    (tx, asked: AskedFor & { readonly inTurn?: ModelChoice | undefined }) =>
      readChosenModel(tx, deps, asked),
  );

  // It asks nothing of the connection, so a task with a dollar limit waits for its provider.
  const hasPrices = kit.readPort(async (tx, asked: AskedFor): Promise<boolean> => {
    const read = await readChoices(tx, deps);

    const picked = pickAskedChoice(read.choices, asked);

    return picked.kind === 'chosen' && hasPrice(deps.providers, picked.choice);
  });

  const listTaskModels = kit.readPort(async (tx) => {
    const read = await readChoices(tx, deps);

    return Object.entries(read.choices.taskModels).map(([name, model]) => ({
      name,
      about: model.about,
      asksFirst: model.asksFirst,
      isPriced: hasPrice(deps.providers, model.choice),
    }));
  });

  // What a request cost in dollars, or null when nixie knows no price for its model.
  const findPrice = (
    _wired: WiredRead,
    model: Pick<ModelChoice, 'provider' | 'model'>,
    usage: ModelUsage,
  ): Promise<number | null> => {
    const listed = providers.find((provider) => provider.id === model.provider);

    return Promise.resolve(listed?.findPrice(model.model, usage) ?? null);
  };

  const writeRefusal = kit.port((tx, end: EndedRequest) => writeKeyRefused(tx, deps, end));

  // For the write that ends a request, so what waits next reads the refusal.
  const noteRequestEnded = async (wired: WiredTx, end: EndedRequest): Promise<void> => {
    if (end.error === 'auth') {
      await writeRefusal(wired, end);
    }
  };

  // Tells the user of a key file that is gone. nixie goes on with the key it has.
  const check = {
    part: 'models',
    weight: 'advice',
    check: async () => {
      const reason = await keyTaker.checkFiles();

      return reason === null ? { isReady: true as const } : { isReady: false as const, reason };
    },
  } as const;

  return { feature, readModel, hasPrices, listTaskModels, findPrice, noteRequestEnded, check };
}

function hasPrice<Profile>(providers: readonly Provider<Profile>[], choice: ModelChoice): boolean {
  const provider = providers.find((candidate) => candidate.id === choice.provider);
  const model = provider?.models.find((candidate) => candidate.id === choice.model);

  return model !== undefined && model.prices !== null;
}
