import { defineFeature } from '@heynixie/kernel';
import { buildReadModels } from './operations/build-read-models.ts';
import { buildRemoveProfile } from './operations/build-remove-profile.ts';
import { buildSetProfile } from './operations/build-set-profile.ts';
import { buildSetRoles } from './operations/build-set-roles.ts';
import { pickAnswerPrice } from './prices/pick-answer-price.ts';
import { modelsSettings } from './settings/models-settings.ts';
import { readModelsState } from './state/read-models-state.ts';
import type {
  ModelRole,
  ModelsOptions,
  ModelsTables,
  PricedAnswer,
  RoleProfile,
  RouteProfile,
} from './types.ts';

// Model profiles, the profile each role runs on, and their prices, kept in the feature's own
// settings. Each call builds its own kit, so every host installs a fresh models feature.
export function models<Profile extends RouteProfile, Prices>(
  options: ModelsOptions<Profile, Prices>,
) {
  const kit = defineFeature<ModelsTables>()({
    name: 'models',
    subjects: { settings: { shortIDPrefix: 'mdl' } },
    migrations: modelsSettings.migrations,
  });

  const feature = kit.feature({
    operations: {
      'models.read': kit.operation(buildReadModels(options)),
      'models.set-profile': kit.operation(buildSetProfile(options)),
      'models.remove-profile': kit.operation(buildRemoveProfile()),
      'models.set-roles': kit.operation(buildSetRoles(options)),
    },
    projections: [kit.projection(modelsSettings.projection)],
  });

  // The profile a request of the role runs on. Which model runs may come from an earlier read; the
  // rates never do, since a request is priced as of the transaction that recorded its start.
  const readRole = kit.readPort(async (tx, role: ModelRole): Promise<RoleProfile<Profile>> => {
    const state = await readModelsState(tx, options);

    const effective = state.effective(role);

    if (effective.kind !== 'set') {
      return effective;
    }

    return {
      kind: 'set',
      from: effective.from,
      profileID: effective.profileID,
      profile: effective.profile,
      contextWindow: effective.contextWindow,
      isPriced: effective.prices !== null,
      issue: effective.issue,
      changedAtMs: effective.changedAtMs,
    };
  });

  // A request's price in dollars at the rates in force when it started, or null when no price
  // applies to it. Runs inside the caller's transaction, with no outside I/O.
  const priceAnswer = kit.readPort(
    async (tx, role: ModelRole, answer: PricedAnswer): Promise<number | null> => {
      const state = await readModelsState(tx, options);

      return pickAnswerPrice({
        effective: state.effective(role),
        makePricer: options.makePricer,
        usage: answer.usage,
        source: answer.source,
        startedAtMs: answer.startedAtMs,
      });
    },
  );

  const hasPrices = kit.readPort(async (tx, role: ModelRole): Promise<boolean> => {
    const state = await readModelsState(tx, options);

    const effective = state.effective(role);

    return effective.kind === 'set' && effective.prices !== null;
  });

  return { feature, readRole, priceAnswer, hasPrices };
}
