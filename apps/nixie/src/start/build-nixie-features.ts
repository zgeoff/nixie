import type { Harness, SendOut } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { devices } from '@heynixie/devices';
import type { OperationsOf, WiredRead } from '@heynixie/kernel';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { PlanLogin } from '@heynixie/models';
import { rules } from '@heynixie/rules';
import { search } from '@heynixie/search';
import type { Encoder } from '@heynixie/search';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { buildNixieAssistant } from '../loop/build-nixie-assistant.ts';
import type { NixieAssistantOptions } from '../loop/build-nixie-assistant.ts';
import { buildNixieModels } from './build-nixie-models.ts';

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

  // The model folder that search encodes meaning with. Left out, search runs on keywords alone, as
  // install and import need.
  readonly encoder?: Encoder;
}

export type NixieFeatures = ReturnType<typeof buildNixieFeatures>;

export type NixieOperations = OperationsOf<NixieFeatures['features'], NixieFeatures['services']>;

// The features and core services the standard distribution installs, built fresh for each host.
export function buildNixieFeatures(options: NixieFeatureOptions) {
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

  const threading = threads({
    actorID: options.actors.assistant.id,
    userID: options.actors.owner.id,
    operationsFor: options.operationsFor,
    exchange: { limit: 20, tells: CONVERSATION_THREAD_ID },
    isRecordSearchable: true,
  });

  const searching = search({
    openKeywordIndex,
    encoder: options.encoder ?? null,
    report: (failure) => {
      console.warn('search', failure);
    },
  });

  return {
    ruling,
    signIn,
    modelChoice,
    outbox: threading.outbox,
    taskTools: assistant.taskTools,
    taskToolNames: assistant.taskToolNames,
    services: [timers(), threading, assistant.agent, searching] as const,
    features: [ruling.feature, signIn.feature, modelChoice.feature, ...assistant.features] as const,
  };
}

function refuseSends(): Promise<SendOut> {
  return Promise.resolve(refuseSend);
}

function refuseSend(): Promise<Response> {
  return Promise.reject(new Error('this model has no credential of its own to send with'));
}
