import type { ModelProvider } from '@heynixie/agent';
import { devices } from '@heynixie/devices';
import { MEMORY_PHRASES_OWNER, MEMORY_SEARCH_OWNER } from '@heynixie/memory';
import type { ProviderProfile } from '@heynixie/model-provider';
import { rules } from '@heynixie/rules';
import { systemClock } from '@zgeoff/std';
import { buildNixieAssistant } from '../loop/build-nixie-assistant.ts';
import type { NixieAssistantOptions } from '../loop/build-nixie-assistant.ts';
import { buildNixieSearch } from '../search/build-nixie-search.ts';
import { buildNixieModels } from './build-nixie-models.ts';
import { systemIDs } from './system-ids.ts';

// The deployment's model: the profile of its one credential binding, which runs until the owner
// chooses another, and how a profile becomes a provider.
export interface NixieModelDeps {
  readonly bootstrap: { readonly profile: ProviderProfile; readonly contextWindow: number } | null;
  readonly makeProvider: (profile: ProviderProfile) => ModelProvider;
}

export interface NixieFeatureOptions extends Omit<
  NixieAssistantOptions,
  'model' | 'prices' | 'readSessionLabel'
> {
  // null runs no turn, as install and import need.
  readonly model: NixieModelDeps | null;
}

// With no model, no turn runs, and every feature's tables and operations are still there. Search
// runs on keywords alone, since nothing runs a turn to search.
const NO_MODEL: Omit<NixieFeatureOptions, 'search'> = {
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
  const options = given ?? {
    ...NO_MODEL,
    search: buildNixieSearch({
      owners: [MEMORY_SEARCH_OWNER, MEMORY_PHRASES_OWNER],
      encoder: null,
      report: () => {},
    }),
  };

  const ruling = rules();
  const signIn = devices();
  const modelChoice = buildNixieModels(options.model?.bootstrap ?? null);

  const assistant = buildNixieAssistant({
    ...options,
    readSessionLabel: signIn.readSessionLabel,
    model:
      options.model === null
        ? null
        : { readRole: modelChoice.readRole, makeProvider: options.model.makeProvider },
    prices: { priceAnswer: modelChoice.priceAnswer, hasPrices: modelChoice.hasPrices },
  });

  return {
    ruling,
    signIn,
    assistant,
    modelChoice,
    features: [ruling.feature, signIn.feature, modelChoice.feature, ...assistant.features] as const,
  };
}
