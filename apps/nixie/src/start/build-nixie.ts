import type { Outage, WriteUpdate } from '@heynixie/agent';
import type { FileStorage } from '@heynixie/files';
import type { Clock, HealthCheck, HostPlan, IDSource, Log } from '@heynixie/kernel';
import type { LogExportPorts } from '@heynixie/log-export';
import type { Network } from '@heynixie/network';
import type { GuestProxies } from '@heynixie/sandboxes';
import type { Encoder } from '@heynixie/search';
import { withSecrets } from '@heynixie/secrets';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import type { CarriedTask } from '../loop/build-nixie-assistant-features.ts';
import type { NixieFeatureOptions, NixieModelDeps } from './build-nixie-features.ts';
import { buildNixieFeatures } from './build-nixie-features.ts';
import { RESULTS_KEPT_MS } from './constants.ts';
import { makeFenceSource } from './make-fence-source.ts';
import { NO_BACKUPS } from './no-backups.ts';
import type { NixieBackups } from './open-nixie-backups.ts';
import type { NetworkSettings } from './pick-network-settings.ts';
import type { Actors } from './types.ts';

export type NixieFeatures = ReturnType<typeof buildNixieFeatures>;

export interface NixieHostDeps {
  readonly clock: Clock;
  readonly ids: IDSource;

  // Where each line goes. The plan's own log cuts every secret the vault knows first.
  readonly log: Log;

  // The health of what the start opened, such as the store and its disk. Left out, health tells of
  // failing work alone.
  readonly checks?: readonly HealthCheck[];

  // What backups reach the store and the disk through. Left out, backups are off.
  readonly backups?: NixieBackups;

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

  // Where the files' sealed bytes go. Left out, the plan keeps no file, as a plan built only to be
  // listed needs.
  readonly fileStorage?: FileStorage;

  // What the network a start opens may reach. Left out, it reaches every public address and no other.
  readonly networkSettings?: NetworkSettings;

  // Each secret the start read from a mounted file, for the vault to scrub. Left out, the vault knows
  // only the secrets it keeps.
  readonly mountedSecrets?: Set<string>;

  // The address that browsers reach nixie at, such as https://nixie.example. Left out, nothing serves
  // a browser, so nobody acts as you from one and nothing takes a passkey tap.
  readonly origin?: string;

  // The SHA-256 of each token that a dashboard or a probe reads with. Left out, nobody reads so.
  readonly readerTokenDigests?: readonly string[];
}

export interface NixiePlanOptions {
  // The IANA zone each time is in until a message of the user's carries one, such as
  // Australia/Sydney.
  readonly homeZone: string;

  // The name the owner's messages show the model. Left out, it is v1's default.
  readonly ownerName?: string;

  // How long the conversation idles before the clock wakes it. Left out, the clock stays off.
  readonly wakeAfterMs?: number;
}

export interface NixieParts extends NixiePlanOptions, NixieHostDeps {
  // The one way out of nixie. Left out, no work reaches anything, as install and a plan built only to
  // be listed need.
  readonly network?: Network;

  // What a sandbox on the public web leaves through. Left out, no kind of sandbox may reach it.
  readonly guestProxies?: GuestProxies;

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

// What the standard distribution is for the installation's actors: its features and services, under
// the policy the rules build, which a signed-out device never reaches. Install, start and the
// one-time import each start a host from it. Nothing here knows about installing.
export function buildNixie(actors: Actors, parts: NixieParts): Nixie {
  return assembleNixie(buildNixieFeatures(actors, toFeatureOptions(parts)), parts.network);
}

export function toFeatureOptions(parts: NixieParts): NixieFeatureOptions {
  return {
    homeZone: parts.homeZone,
    ownerName: parts.ownerName ?? null,
    model: parts.model ?? null,
    encoder: parts.encoder ?? null,
    wakeAfterMs: parts.wakeAfterMs ?? null,
    outage: parts.outage ?? null,
    ...(parts.readCarriedTask === undefined ? {} : { readCarriedTask: parts.readCarriedTask }),
    codeRunner: parts.code ?? null,
    clock: parts.clock,
    newFence: makeFenceSource(parts.ids),
    ...(parts.onUpdate === undefined ? {} : { onUpdate: parts.onUpdate }),
    fileStorage: parts.fileStorage ?? null,
    guestProxies: parts.guestProxies ?? null,
    mountedSecrets: parts.mountedSecrets ?? new Set(),
    readerTokenDigests: parts.readerTokenDigests ?? [],
    origin: parts.origin ?? null,
    logExport: parts.logExport ?? null,
    log: parts.log,
    backups: parts.backups ?? NO_BACKUPS,
    checks: parts.checks ?? [],
  };
}

// The plan on features already built, under the policy the rules build over all of them.
export function assembleNixie(built: NixieFeatures, network?: Network): Nixie {
  const features = built.features;
  const services = built.services;

  return {
    built,
    features,
    services,
    capabilities: built.capabilities,
    policy: built.signedIn.guard(built.ruling.policy),
    onAnswered: built.ruling.recordAnswer,
    policyTimeoutMs: POLICY_TIMEOUT_MS,
    you: built.you,
    whenUnknown: { read: 'fail', change: 'ask' },
    resultsKeptMs: RESULTS_KEPT_MS,
    readFileFacts: built.files.readFileFacts,
    scrubText: built.vault.scrubText,
    scrubPayload: built.vault.scrubPayload,
    outbox: built.assistant.outbox,
    log: built.log,
    ports: built.ports,
    ...(network === undefined ? {} : { network: withSecrets(network, built.vault.unsealing) }),
  };
}
