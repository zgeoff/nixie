import type { ModelProvider } from '@heynixie/agent';
import { devices } from '@heynixie/devices';
import { toKeylessPayload } from '@heynixie/files';
import type { FileStorage } from '@heynixie/files';
import type { Feature, OperationsOf } from '@heynixie/kernel';
import { createLogExport } from '@heynixie/log-export';
import type { LogExportPorts } from '@heynixie/log-export';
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
import type { NixieCapabilities } from './build-nixie-capabilities.ts';
import { buildNixieModels } from './build-nixie-models.ts';
import { buildNixieSearch } from './build-nixie-search.ts';
import { buildNixieServices } from './build-nixie-services.ts';
import { MAX_MANDATE_HOURS } from './constants.ts';
import { systemIDs } from './system-ids.ts';
import type { Actors, UntypedFeature } from './types.ts';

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

  // Where the files' sealed bytes go. null for a plan that is only listed, which keeps none.
  readonly fileStorage: FileStorage | null;

  // What the vault's renewals and revokes leave through: the network's fetch. null for install and
  // a plan that is only listed, which fetch nothing, so each send there throws.
  readonly vaultSend: VaultSend | null;

  // The reader of the whole log, and what writes an export's file. null for install and a plan that
  // is only listed, which export nothing.
  readonly logExport: LogExportPorts | null;
}

export type NixieFeatureParts = ReturnType<typeof buildNixieFeatureParts>;

export interface NixieTables {
  // What each caller reaches now.
  readonly capabilities: NixieCapabilities;

  // The same with a code runner set, whose tasks column is every tool a job may be granted.
  readonly grantable: NixieCapabilities;

  // Each feature's operations as it declares them, which name their own tools.
  readonly operations: Feature['operations'];
}

type NixieAssistant = ReturnType<typeof buildNixieAssistant>;

// The distribution's own features, then any whose operations the host's types don't name.
type PlanFeatures = readonly [
  ...NixieFeatureParts['features'],
  NixieAssistant['tasks'],
  ...UntypedFeature[],
];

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
  logExport: null,
};

// The features, services and capabilities table the standard distribution installs, built fresh
// for each host. Start and the migration snapshot both read these lists, so revisions.txt names
// every migration a start applies.
export function buildNixieFeatures(actors: Actors, given?: NixieFeatureOptions) {
  const options = given ?? NO_MODEL;
  const parts = buildNixieFeatureParts(actors, options);

  return assembleNixieFeatures(actors, parts, buildNixieTables(parts.features, options), options);
}

export function buildNixieTables(
  features: readonly Feature[],
  options: Pick<NixieFeatureOptions, 'codeRunner'>,
): NixieTables {
  return {
    capabilities: buildNixieCapabilities({ hasCode: options.codeRunner !== null, features }),
    grantable: buildNixieCapabilities({ hasCode: true, features }),
    operations: Object.fromEntries(
      features.flatMap((feature) => Object.entries(feature.operations)),
    ),
  };
}

// The rest of the plan's features and services, wired to the tables.
export function assembleNixieFeatures(
  actors: Actors,
  parts: NixieFeatureParts,
  tables: NixieTables,
  options: NixieFeatureOptions,
) {
  const capabilities = tables.capabilities;
  const searching = buildNixieSearch(options.encoder, options.ownerName);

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
    {
      forKind: capabilities.forKind,
      grantable: tables.grantable.forKind('tasks'),
      operations: tables.operations,
    },
    assistantOptions,
  );

  const features: PlanFeatures = [...parts.features, assistant.tasks];

  return {
    ruling: parts.ruling,
    signIn: parts.signIn,
    modelChoice: parts.modelChoice,
    assistant,
    capabilities,
    features,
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
export function buildNixieFeatureParts(actors: Actors, options: NixieFeatureOptions) {
  const ruling = createRules({ maxMandateHours: MAX_MANDATE_HOURS });
  const signIn = devices();
  const modelChoice = buildNixieModels(options.model?.bootstrap ?? null);
  const files = buildNixieFiles(actors, options.fileStorage);
  const vault = secrets.create({ send: options.vaultSend ?? sendNothing });
  const assistant = buildNixieAssistantFeatures(actors, { ...options, files });

  const logExport = createLogExport({
    ports: options.logExport,
    canHoldSecret: vault.canHoldSecret,
    toKeylessPayload,
    scrubText: vault.scrubText,
  });

  return {
    ruling,
    signIn,
    modelChoice,
    files,
    vault,
    assistant,
    features: [
      ruling.feature,
      signIn.feature,
      modelChoice.feature,
      logExport,
      ...assistant.features,
    ] as const,
  };
}

// The vault's way out on install and on a plan only listed, where nothing renews or revokes.
function sendNothing(url: string): Promise<Response> {
  return Promise.reject(new Error(`this plan has no network, so nothing was sent to ${url}`));
}
