import type { Harness } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { devices } from '@heynixie/devices';
import type { OperationsOf } from '@heynixie/kernel';
import type { ProviderProfile } from '@heynixie/model-provider';
import { models } from '@heynixie/models';
import type { FirstModel, Provider } from '@heynixie/models';
import type { Replay } from '@heynixie/replay';
import { rules } from '@heynixie/rules';
import { scripts, withScripts } from '@heynixie/scripts';
import { search } from '@heynixie/search';
import type { Encoder } from '@heynixie/search';
import type { KeyedFetch } from '@heynixie/secrets';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { buildNixieAssistant } from '../loop/build-nixie-assistant.ts';
import type { NixieAssistantOptions } from '../loop/build-nixie-assistant.ts';
import { buildScriptWords } from '../tools/build-script-words.ts';

// Where models may run, what runs until the user chooses, and how a profile becomes a provider.
export interface NixieModelDeps {
  readonly providers: readonly Provider<ProviderProfile>[];
  readonly first?: FirstModel;
  readonly makeProvider: Harness<ProviderProfile>;

  // The network, which takes keys. Left out, the harness has a way out of its own.
  readonly fetch?: KeyedFetch;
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

  // Replays the model's scripts. Left out, every script is refused.
  readonly replay?: Replay;

  // The model gets the one tool that runs scripts, and no regular ones.
  readonly hasOnlyScripts?: boolean;
}

export type NixieFeatures = ReturnType<typeof buildNixieFeatures>;

export type NixieOperations = OperationsOf<NixieFeatures['features'], NixieFeatures['services']>;

// The features and core services the standard distribution installs, built fresh for each host.
export function buildNixieFeatures(options: NixieFeatureOptions) {
  const ruling = rules();
  const scripting = scripts({ replay: options.replay ?? null });
  const signIn = devices();

  const modelChoice = models<ProviderProfile>({
    providers: options.model?.providers ?? [],
    fetch: options.model?.fetch ?? refuseSend,
    ...(options.model?.first === undefined ? {} : { first: options.model.first }),
  });

  const assistant = buildNixieAssistant({
    ...options,
    readSessionLabel: signIn.readSessionLabel,
    wrapTools: (tools, surface) =>
      withScripts(tools, scripting, {
        clock: options.clock,
        gate: surface.gate,
        words: buildScriptWords(surface),
        isAlone: options.hasOnlyScripts === true,
      }),
    model:
      options.model === null
        ? null
        : {
            readRole: modelChoice.readRole,
            makeProvider: options.model.makeProvider,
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
    features: [
      ruling.feature,
      signIn.feature,
      modelChoice.feature,
      ...assistant.features,
      scripting.feature,
    ] as const,
  };
}

function refuseSend(): Promise<Response> {
  return Promise.reject(new Error('this model has no credential of its own to send with'));
}
