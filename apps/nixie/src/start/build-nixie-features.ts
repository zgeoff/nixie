import type { Harness, SendOut } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { devices } from '@heynixie/devices';
import type { WiredRead } from '@heynixie/kernel';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { PlanLogin } from '@heynixie/models';
import { rules } from '@heynixie/rules';
import { timers } from '@heynixie/scheduling';
import { threads } from '@heynixie/threads';
import { systemClock } from '@zgeoff/std';
import { buildNixieAssistant } from '../loop/build-nixie-assistant.ts';
import type { NixieAssistantOptions } from '../loop/build-nixie-assistant.ts';
import { buildNixieModels } from './build-nixie-models.ts';
import { systemIDs } from './system-ids.ts';

// The deployment's model: the profile of its one credential binding, which runs until the owner
// chooses another, and how a profile becomes a provider.
export interface NixieModelDeps {
  readonly bootstrap: { readonly profile: ProviderProfile; readonly contextWindow: number } | null;
  readonly makeProvider: Harness<ProviderProfile>;

  // Sends with a profile's credential on the request, or null while it can't. Left out, the harness
  // has a way of its own.
  readonly sendFor?: (wired: WiredRead, profile: ProviderProfile) => Promise<SendOut | null>;

  // A plan the user signs in to from the web app. It needs the secrets service in the plan.
  readonly plan?: PlanLogin;
}

export interface NixieFeatureOptions extends Omit<
  NixieAssistantOptions,
  'model' | 'prices' | 'readSessionLabel'
> {
  // null runs no turn, as install and import need.
  readonly model: NixieModelDeps | null;
}

// With no model, no turn runs, and every feature's tables and operations are still there.
const NO_MODEL: NixieFeatureOptions = {
  zone: () => 'UTC',
  ids: systemIDs,
  ownerName: null,
  model: null,
  wakeAfterMs: null,
  codeRunner: null,
  clock: systemClock,
};

// The features the standard distribution installs, built fresh for each host. Start and the
// migration snapshot both read this list, so revisions.txt names every migration a start applies.
export function buildNixieFeatures(given?: NixieFeatureOptions) {
  const options = given ?? NO_MODEL;
  const ruling = rules();
  const signIn = devices();

  const modelChoice = buildNixieModels(
    options.model?.bootstrap ?? null,
    options.model?.plan ?? null,
  );

  const assistant = buildNixieAssistant({
    ...options,
    readSessionLabel: signIn.readSessionLabel,
    model:
      options.model === null
        ? null
        : {
            readRole: modelChoice.readRole,
            makeProvider: options.model.makeProvider,
            sendFor: options.model.sendFor ?? refuseSends,
          },
    prices: { priceAnswer: modelChoice.priceAnswer, hasPrices: modelChoice.hasPrices },
  });

  const running = assistant.threading;

  // The actors arrive at bind, so the services read them when they first need one.
  const threading =
    running === null
      ? null
      : threads({
          get actorID() {
            return assistant.readActorIDs().assistant;
          },
          get userID() {
            return assistant.readActorIDs().owner;
          },
          operationsFor: running.operationsFor,
          exchange: { limit: 20, tells: CONVERSATION_THREAD_ID },
        });

  const services = [
    timers(),
    ...(running === null || threading === null ? [] : [threading, running.agent]),
  ];

  return {
    threading,
    services,

    // What the services keep in the store, beside what the features do.
    owners: services.flatMap((service) => (service.owner === undefined ? [] : [service.owner])),
    ruling,
    signIn,
    assistant,
    modelChoice,
    features: [ruling.feature, signIn.feature, modelChoice.feature, ...assistant.features] as const,
  };
}

function refuseSends(): Promise<SendOut> {
  return Promise.resolve(refuseSend);
}

function refuseSend(): Promise<Response> {
  return Promise.reject(new Error('this model has no credential of its own to send with'));
}
