import type { Outage, WriteUpdate } from '@heynixie/agent';
import type { FileStorage } from '@heynixie/files';
import { listOperations } from '@heynixie/kernel';
import type { Clock, Feature, HostPlan, IDSource, Service } from '@heynixie/kernel';
import type { LogExportPorts } from '@heynixie/log-export';
import type { WaysOut } from '@heynixie/network';
import type { Encoder } from '@heynixie/search';
import type { SecretScrub } from '@heynixie/secrets';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import type { CarriedTask } from '../loop/build-nixie-assistant-features.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import type { NixieFeatureOptions, NixieModelDeps } from './build-nixie-features.ts';
import { buildNixieFeatures } from './build-nixie-features.ts';
import { RESULTS_KEPT_MS } from './constants.ts';
import type { Actors } from './types.ts';

export type NixieFeatures = ReturnType<typeof buildNixieFeatures>;

export interface NixieWorkerFailure {
  readonly worker: string;
  readonly reason: string;
}

export interface NixieHostDeps {
  readonly clock: Clock;
  readonly ids: IDSource;

  // The deployment's model binding. Left out, each turn waits for one, as install and import need.
  readonly model?: NixieModelDeps;

  // What a one-time import carries over into each task it creates. A running start leaves it out.
  readonly readCarriedTask?: () => CarriedTask | null;

  // The time nixie was off before this start. Left out, it was not off for long.
  readonly outage?: Outage;

  // Where the model's code runs. Left out, every code run refuses and says nixie has no code image.
  readonly code?: NixieCodeRunner;

  // The model folder that search encodes meaning with. Left out, search runs on keywords alone, as
  // install and import need.
  readonly encoder?: Encoder;

  // Gets each step of every thread's running turn, such as the previews the served live stream
  // carries. Left out, nobody watches.
  readonly onUpdate?: WriteUpdate;

  // Gets each worker's failed work, and each service still not ready 10 s into the start. Left
  // out, nobody hears of either.
  readonly onWorkerFailure?: (failure: NixieWorkerFailure) => void;

  // Where the files' sealed bytes go. Left out, the plan keeps no file, as a plan built only to be
  // listed needs.
  readonly fileStorage?: FileStorage;

  // Holds each secret that nixie reads outside its vault, such as the sandbox host's token, and the
  // vault adds its own. Left out, nixie read none.
  readonly scrub?: SecretScrub;

  // The host's own addresses, then the deny list, which the network a start opens never reaches.
  // Left out, it denies only what is not public.
  readonly deniedRanges?: readonly string[];
}

export interface NixiePlanOptions {
  // The IANA zone a rule's local time reads in, such as Australia/Sydney.
  readonly zone: string;

  // The name the owner's messages show the model. Left out, it is v1's default.
  readonly ownerName?: string;

  // How long the conversation idles before the clock wakes it. Left out, the clock stays off.
  readonly wakeAfterMs?: number;
}

export interface NixieParts extends NixiePlanOptions, NixieHostDeps {
  // The one way out of nixie, which the vault's renewals and revokes leave through. Left out, the
  // vault sends nothing, as install and a plan built only to be listed need.
  readonly network?: WaysOut;

  // What the export of the whole log reads and writes through. Left out, the export fails, as on
  // install and a plan built only to be listed.
  readonly logExport?: LogExportPorts;
}

export interface Nixie extends HostPlan<NixieFeatures['features'], NixieFeatures['services']> {
  readonly built: NixieFeatures;
  readonly services: NixieFeatures['services'];
  readonly capabilities: NixieFeatures['capabilities'];
}

const POLICY_TIMEOUT_MS = 5000;

// What the standard distribution is for the installation's actors: its features and services,
// under the policy the rules build. Install, start and the one-time import each start a host from
// it. Nothing here knows about installing.
export function buildNixie(actors: Actors, parts: NixieParts): Nixie {
  return assembleNixie(actors, buildNixieFeatures(actors, toFeatureOptions(parts)), parts);
}

export function toFeatureOptions(parts: NixieParts): NixieFeatureOptions {
  return {
    zone: () => parts.zone,
    ownerName: parts.ownerName ?? null,
    model: parts.model ?? null,
    encoder: parts.encoder ?? null,
    wakeAfterMs: parts.wakeAfterMs ?? null,
    outage: parts.outage ?? null,
    ...(parts.readCarriedTask === undefined ? {} : { readCarriedTask: parts.readCarriedTask }),
    codeRunner: parts.code ?? null,
    clock: parts.clock,
    ...(parts.onUpdate === undefined ? {} : { onUpdate: parts.onUpdate }),
    fileStorage: parts.fileStorage ?? null,
    vaultSend: parts.network?.fetch ?? null,
    scrub: parts.scrub ?? null,
    logExport: parts.logExport ?? null,
  };
}

// The plan on features already built, under the policy the rules build over all of them.
export function assembleNixie(
  actors: Actors,
  built: NixieFeatures,
  parts: Pick<NixieParts, 'zone'>,
): Nixie {
  const features = built.features;
  const services = built.services;
  const causeTypes = collectSubjectTypes(features, services);

  return {
    built,
    features,
    services,
    capabilities: built.capabilities,
    policy: built.ruling.policy(
      buildNixieConsent(
        actors,
        () => parts.zone,
        () => listOperations(features, services),
        {
          causeTypes,
          isBrought: (operation) =>
            features.some((installed) =>
              (installed.features?.() ?? []).some((brought) =>
                Object.hasOwn(brought.operations, operation),
              ),
            ),
        },
      ),
    ),
    policyTimeoutMs: POLICY_TIMEOUT_MS,
    resultsKeptMs: RESULTS_KEPT_MS,
    readFileFacts: built.files.readFileFacts,
    scrubText: built.vault.scrubText,
    outbox: { get: () => built.assistant.outbox },
  };
}

// Every subject type that a feature or a service's owner declares, which a cause may name.
function collectSubjectTypes(
  features: readonly Feature[],
  services: readonly Service[],
): ReadonlySet<string> {
  const owners = [...features, ...services.flatMap((service) => service.owner ?? [])];

  return new Set(
    owners.flatMap((owner) =>
      Object.keys(owner.subjects).map((subject) => `${owner.name}.${subject}`),
    ),
  );
}
