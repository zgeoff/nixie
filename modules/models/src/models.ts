import { defineFeature } from '@heynixie/kernel';
import type { KeyedFetch } from '@heynixie/secrets';
import { buildChoose } from './operations/build-choose.ts';
import { buildConnect } from './operations/build-connect.ts';
import { buildDisconnect } from './operations/build-disconnect.ts';
import { buildReadModels } from './operations/build-read-models.ts';
import { buildKeyrings } from './providers/read-connection.ts';
import { takeKey } from './providers/take-key.ts';
import { TAKEN_KEY_PROJECTION } from './providers/taken-key-projection.ts';
import { readChoice, readRoleModel } from './roles/read-role-model.ts';
import { modelsSettings } from './settings/models-settings.ts';
import { createConnectTables } from './sign-in/create-connect-tables.ts';
import { runSignIns } from './sign-in/run-sign-ins.ts';
import { SIGN_IN_PROJECTION } from './sign-in/sign-in-projection.ts';
import type {
  AskedModel,
  FirstModel,
  ModelRole,
  ModelsTables,
  PricedAnswer,
  Provider,
  RoleModel,
} from './types.ts';

const SIGN_IN_EVERY_MS = 60_000;
const SIGN_IN_BACK_OFF_MS = 5000;
const TAKE_KEY_EVERY_MS = 60_000;
const TAKE_KEY_BACK_OFF_MS = 5000;

export interface ModelsOptions<Profile> {
  // Where models may run, in the order the page shows them.
  readonly providers: readonly Provider<Profile>[];

  // The network, which takes keys. Every request to a provider leaves through it.
  readonly fetch: KeyedFetch;

  // What the deployment sets up. Left out, every turn waits until the user chooses a model.
  readonly first?: FirstModel;
}

// Which providers the user connected, and which model the conversation and tasks run on. It knows no
// provider by name, and no provider's address.
export function models<Profile>(options: ModelsOptions<Profile>) {
  const providers = options.providers;
  const first = options.first ?? null;
  const keyrings = buildKeyrings(providers);
  const deps = { providers, keyrings, first, fetch: options.fetch };

  const kit = defineFeature<ModelsTables>()({
    name: 'models',
    subjects: { settings: { shortIDPrefix: 'v' }, login: {} },
    migrations: [...modelsSettings.migrations, { name: 'create-connect', up: createConnectTables }],
    uses: keyrings,
  });

  const codes = providers.flatMap((provider) =>
    provider.connect.kind === 'code' ? [{ id: provider.id, signIn: provider.connect }] : [],
  );

  const nextAtMs = new Map<string, number>();

  const feature = kit.feature({
    operations: {
      'models.read': kit.operation(buildReadModels(deps)),
      'models.connect': kit.operation(buildConnect(providers, keyrings)),
      'models.disconnect': kit.operation(buildDisconnect(providers, keyrings)),
      'models.choose': kit.operation(buildChoose(providers)),
    },
    projections: [
      kit.projection(modelsSettings.projection),
      kit.projection(SIGN_IN_PROJECTION),
      kit.projection(TAKEN_KEY_PROJECTION),
    ],
    workers: [
      ...(codes.length === 0
        ? []
        : [
            kit.worker({
              name: 'sign-in',
              everyMs: SIGN_IN_EVERY_MS,
              backOffMs: SIGN_IN_BACK_OFF_MS,
              wakesOnCommit: true,

              // The user signs in whether or not nixie is paused.
              runsWhileHeld: true,
              work: (context) =>
                runSignIns(context, { codes, keyrings, send: options.fetch, nextAtMs }),
            }),
          ]),
      ...(first?.readKey === undefined
        ? []
        : [
            kit.worker({
              name: 'take-key',
              everyMs: TAKE_KEY_EVERY_MS,
              backOffMs: TAKE_KEY_BACK_OFF_MS,
              runsWhileHeld: true,
              work: (context) => takeKey(context, first, keyrings),
            }),
          ]),
    ],
  });

  const readRole = kit.readPort(
    (tx, role: ModelRole, asked?: AskedModel | null): Promise<RoleModel<Profile>> =>
      readRoleModel(tx, deps, role, asked ?? null),
  );

  // A request's price in dollars, or null when none applies to it. A change of the role's model while
  // the request ran gives null, so a capped run stops and never counts the usage as free.
  const priceAnswer = kit.readPort(
    async (
      tx,
      role: ModelRole,
      answer: PricedAnswer,
      asked?: AskedModel | null,
    ): Promise<number | null> => {
      const picked = await readChoice(tx, deps, role, asked ?? null);

      const choice = picked.choice;

      if (
        choice === null ||
        answer.source.model !== choice.model ||
        (picked.changedAtMs !== null && picked.changedAtMs >= answer.startedAtMs)
      ) {
        return null;
      }

      const provider = providers.find((candidate) => candidate.id === choice.provider);

      return provider?.price(choice.model, answer.usage) ?? null;
    },
  );

  // It asks nothing of the connection, so a task with a limit waits for its provider and doesn't fail.
  const hasPrices = kit.readPort(
    async (tx, role: ModelRole, asked?: AskedModel | null): Promise<boolean> => {
      const picked = await readChoice(tx, deps, role, asked ?? null);

      const offered = providers
        .find((candidate) => candidate.id === picked.choice?.provider)
        ?.models.find((model) => model.id === picked.choice?.model);

      return offered !== undefined && offered.prices !== null;
    },
  );

  return { feature, readRole, priceAnswer, hasPrices };
}
