import type { ModelProvider } from '@heynixie/agent';
import { devices } from '@heynixie/devices';
import type { FileStorage } from '@heynixie/files';
import type { OperationsOf } from '@heynixie/kernel';
import type { ProviderProfile } from '@heynixie/model-provider';
import { createRules } from '@heynixie/rules';
import type { Encoder } from '@heynixie/search';
import { secrets } from '@heynixie/secrets';
import { systemClock } from '@zgeoff/std';
import { buildNixieFiles } from '../files/build-nixie-files.ts';
import { buildNixieAssistantFeatures } from '../loop/build-nixie-assistant-features.ts';
import type { NixieAssistantOptions } from '../loop/build-nixie-assistant-features.ts';
import { buildNixieAssistant } from '../loop/build-nixie-assistant.ts';
import { buildNixieCapabilities } from './build-nixie-capabilities.ts';
import { buildNixieModels } from './build-nixie-models.ts';
import { buildNixieSearch } from './build-nixie-search.ts';
import { buildNixieServices } from './build-nixie-services.ts';
import { MAX_MANDATE_HOURS } from './constants.ts';
import { systemIDs } from './system-ids.ts';
import type { Actors, BuildAddedFeatures } from './types.ts';

// The deployment's model: the profile of its one credential binding, which runs until the owner
// chooses another, and how a profile becomes a provider.
export interface NixieModelDeps {
  readonly bootstrap: { readonly profile: ProviderProfile; readonly contextWindow: number } | null;
  readonly makeProvider: (profile: ProviderProfile) => ModelProvider;
}

type VaultSend = Parameters<typeof secrets.create>[0]['send'];

export interface NixieFeatureOptions extends Omit<NixieAssistantOptions, 'model' | 'prices'> {
  // null runs no turn, as install and import need.
  readonly model: NixieModelDeps | null;

  // What search encodes meaning with. null runs search on keywords alone, as install and import
  // need.
  readonly encoder: Encoder | null;

  // Rows for the operations of a feature a test adds to the plan.
  readonly addedRows?: Readonly<Record<string, readonly string[]>>;

  // The features a test adds to the plan. Left out, the plan adds none.
  readonly buildAddedFeatures?: BuildAddedFeatures;

  // Where the files' sealed bytes go. null for a plan that is only listed, which keeps none.
  readonly fileStorage: FileStorage | null;

  // What the vault's renewals and revokes leave through: the network's fetch. null for install and
  // a plan that is only listed, which fetch nothing, so each send there throws.
  readonly vaultSend: VaultSend | null;
}

type NixieFeatureParts = ReturnType<typeof buildNixieFeatureParts>;

type NixieAssistant = ReturnType<typeof buildNixieAssistant>;

// Every operation the standard distribution installs, which the capabilities table has a row for.
// It reads the features before the table and what the assistant wires after it, so the table's type
// never depends on the table.
export type NixieOperations = OperationsOf<
  readonly [...NixieFeatureParts['features'], NixieAssistant['tasks']],
  readonly [
    ...ReturnType<typeof buildNixieServices>,
    NixieFeatureParts['files'],
    NixieFeatureParts['vault'],
    NixieAssistant['agent'],
  ]
>;

// With no model, no turn runs, and every feature's tables and operations are still there. Search
// runs on keywords alone, since nothing runs a turn to search.
const NO_MODEL: NixieFeatureOptions = {
  zone: () => 'UTC',
  ids: systemIDs,
  ownerName: null,
  model: null,
  encoder: null,
  wakeAfterMs: null,
  codeRunner: null,
  clock: systemClock,
  fileStorage: null,
  vaultSend: null,
};

// The features, services and capabilities table the standard distribution installs, built fresh
// for each host. Start and the migration snapshot both read these lists, so revisions.txt names
// every migration a start applies.
export function buildNixieFeatures(actors: Actors, given?: NixieFeatureOptions) {
  const options = given ?? NO_MODEL;
  const searching = buildNixieSearch(options.encoder, options.ownerName);
  const parts = buildNixieFeatureParts(actors, options);
  const added = options.addedRows === undefined ? {} : { addedRows: options.addedRows };

  const capabilities = buildNixieCapabilities({
    hasCode: options.codeRunner !== null,
    features: parts.features,
    ...added,
  });

  const grantable = buildNixieCapabilities({ hasCode: true, features: parts.features, ...added });

  const assistantOptions = {
    ...options,
    model:
      options.model === null
        ? null
        : { readRole: parts.modelChoice.readRole, makeProvider: options.model.makeProvider },
    prices: { priceAnswer: parts.modelChoice.priceAnswer, hasPrices: parts.modelChoice.hasPrices },
  };

  const assistant = buildNixieAssistant(
    actors,
    parts.assistant,
    { forKind: capabilities.forKind, grantable: grantable.forKind('tasks') },
    assistantOptions,
  );

  return {
    ruling: parts.ruling,
    signIn: parts.signIn,
    modelChoice: parts.modelChoice,
    assistant,
    capabilities,
    features: [
      ...parts.features,
      assistant.tasks,
      ...(options.buildAddedFeatures?.(parts.vault) ?? []),
    ] as const,
    files: parts.files,
    vault: parts.vault,
    search: searching,
    services: [
      ...buildNixieServices(options.zone(), options.codeRunner),
      searching,
      parts.files,
      parts.vault,
      assistant.agent,
    ] as const,
  };
}

// The features that the capabilities table types against, built before it.
function buildNixieFeatureParts(actors: Actors, options: NixieFeatureOptions) {
  const ruling = createRules({ maxMandateHours: MAX_MANDATE_HOURS });
  const signIn = devices();
  const modelChoice = buildNixieModels(options.model?.bootstrap ?? null);
  const files = buildNixieFiles(actors, options.fileStorage);
  const vault = secrets.create({ send: options.vaultSend ?? sendNothing });
  const assistant = buildNixieAssistantFeatures(actors, { ...options, files });

  return {
    ruling,
    signIn,
    modelChoice,
    files,
    vault,
    assistant,
    features: [ruling.feature, signIn.feature, modelChoice.feature, ...assistant.features] as const,
  };
}

// The vault's way out on install and on a plan only listed, where nothing renews or revokes.
function sendNothing(url: string): Promise<Response> {
  return Promise.reject(new Error(`this plan has no network, so nothing was sent to ${url}`));
}
