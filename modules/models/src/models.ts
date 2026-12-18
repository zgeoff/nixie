import type { SendOut } from '@heynixie/agent';
import { defineFeature } from '@heynixie/kernel';
import { secret } from '@heynixie/secrets';
import { buildReadModels } from './operations/build-read-models.ts';
import { buildRemoveProfile } from './operations/build-remove-profile.ts';
import { buildSetProfile } from './operations/build-set-profile.ts';
import { buildSetRoles } from './operations/build-set-roles.ts';
import { pickAnswerPrice } from './prices/pick-answer-price.ts';
import { modelsSettings } from './settings/models-settings.ts';
import { buildSignIn } from './sign-in/build-sign-in.ts';
import { createSignInTable } from './sign-in/create-sign-in-table.ts';
import { runSignIn } from './sign-in/run-sign-in.ts';
import type { SignInPace } from './sign-in/run-sign-in.ts';
import { SIGN_IN_PROJECTION } from './sign-in/sign-in-projection.ts';
import { readModelsState } from './state/read-models-state.ts';
import type {
  ModelRole,
  ModelsOptions,
  ModelsTables,
  PricedAnswer,
  RoleProfile,
  RouteProfile,
} from './types.ts';

const SIGN_IN_EVERY_MS = 60_000;
const SIGN_IN_BACK_OFF_MS = 5000;

// Model profiles, the profile each role runs on, and their prices, kept in the feature's own
// settings. Each call builds its own kit, so every host installs a fresh models feature.
export function models<Profile extends RouteProfile, Prices>(
  options: ModelsOptions<Profile, Prices>,
) {
  const plan = options.plan ?? null;

  const logins =
    plan === null ? null : secret({ type: 'plan', sites: plan.sites, signIn: plan.signIn });

  const kit = defineFeature<ModelsTables>()({
    name: 'models',
    subjects: { settings: { shortIDPrefix: 'v' }, login: {} },
    migrations: [...modelsSettings.migrations, { name: 'create-sign-in', up: createSignInTable }],
    uses: logins === null ? {} : { logins },
  });

  const pace: SignInPace = { nextAtMs: 0 };

  const feature = kit.feature({
    operations: {
      'models.read': kit.operation(buildReadModels(options, logins)),
      'models.sign-in': kit.operation(buildSignIn(plan !== null)),
      'models.set-profile': kit.operation(buildSetProfile(options)),
      'models.remove-profile': kit.operation(buildRemoveProfile()),
      'models.set-roles': kit.operation(buildSetRoles(options)),
    },
    projections: [kit.projection(modelsSettings.projection), kit.projection(SIGN_IN_PROJECTION)],
    workers:
      plan === null || logins === null
        ? []
        : [
            kit.worker({
              name: 'sign-in',
              everyMs: SIGN_IN_EVERY_MS,
              backOffMs: SIGN_IN_BACK_OFF_MS,
              wakesOnCommit: true,

              // The user signs in whether or not nixie is paused.
              runsWhileHeld: true,
              work: (context) => runSignIn(context, plan, logins, pace),
            }),
          ],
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

  // Sends on the plan, or null while nobody is signed in to it, so every thread on it waits.
  const readPlanSend = kit.readPort(async (tx): Promise<SendOut | null> => {
    const listed = logins === null ? null : await logins.list(tx);
    const login = listed?.kept.at(-1);

    if (plan === null || logins === null || login === undefined || login.isEnded) {
      return null;
    }

    const key = logins.key(login.ref);

    return (url, init) => plan.fetch(url, { ...init, key });
  });

  return { feature, readRole, priceAnswer, hasPrices, readPlanSend };
}
