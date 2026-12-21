import type { WriteUpdate } from '@heynixie/agent';
import type { FileStorage } from '@heynixie/files';
import { listOperations } from '@heynixie/kernel';
import type { Clock, HostPlan, IDSource } from '@heynixie/kernel';
import { MEMORY_SEARCH_OWNER } from '@heynixie/memory';
import type { WaysOut } from '@heynixie/network';
import type { Encoder } from '@heynixie/search';
import type { CarriedJob } from '@heynixie/tasks';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildNixieSearch } from '../search/build-nixie-search.ts';
import { closeNixieSearch } from '../search/close-nixie-search.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import type { NixieModelDeps } from './build-nixie-features.ts';
import { buildNixieFeatures } from './build-nixie-features.ts';
import { NIXIE_STOP_TIMEOUT_MS, RESULTS_KEPT_MS } from './constants.ts';
import type { Actors, BuildAddedFeatures } from './types.ts';

export type NixieFeatures = ReturnType<typeof buildNixieFeatures>;

interface NixieWorkerFailure {
  readonly worker: string;
  readonly reason: string;
}

export interface NixieHostDeps {
  readonly clock: Clock;
  readonly ids: IDSource;

  // The deployment's model binding. Left out, no turn runs, as install and import need.
  readonly model?: NixieModelDeps;

  // What a one-time import carries over into each job it schedules. A running start leaves it out.
  readonly readCarriedJob?: () => CarriedJob | null;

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

  // Rows of the capabilities table for the operations of a feature a test adds to the plan, each
  // with its callers, such as the conversation.
  readonly addedRows?: Readonly<Record<string, readonly string[]>>;

  // The features a test adds to the plan, built on the plan's own vault. Left out, the plan adds
  // none.
  readonly buildAddedFeatures?: BuildAddedFeatures;

  // Where the files' sealed bytes go. Left out, the plan keeps no file, as a plan built only to be
  // listed needs.
  readonly fileStorage?: FileStorage;

  // The one way out of nixie, which the vault's renewals and revokes leave through. Left out, the
  // vault sends nothing, as install and a plan built only to be listed need.
  readonly network?: WaysOut;

  // The host's own addresses, then the deny list, which the network a start opens never reaches
  // when no network is passed. Left out, it denies only what is not public.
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

export interface NixieParts extends NixiePlanOptions, NixieHostDeps {}

export interface Nixie extends HostPlan<NixieFeatures['features'], NixieFeatures['services']> {
  readonly built: NixieFeatures;
  readonly services: NixieFeatures['services'];
  readonly capabilities: NixieFeatures['capabilities'];

  // Closes the plan's search. Run it after the host stops, or after it fails to start.
  // Waits at most the host's stop timeout, and returns what is still closing in the stop report's
  // words.
  readonly closeSearch: () => Promise<readonly string[]>;
}

const POLICY_TIMEOUT_MS = 5000;

// What the standard distribution is for the installation's actors: its features and services,
// under the policy the rules build. Install, start and the one-time import each start a host from
// it. Nothing here knows about installing.
export function buildNixie(actors: Actors, parts: NixieParts): Nixie {
  const search = buildNixieSearch({
    owners: [MEMORY_SEARCH_OWNER],
    encoder: parts.encoder ?? null,
    report: (failure) => {
      console.warn('search', failure);
    },
  });

  // A throw before the host exists leaves no one to close the search, so close it here.
  let built: NixieFeatures;

  try {
    built = buildNixieFeatures(actors, {
      search,
      zone: () => parts.zone,
      ownerName: parts.ownerName ?? null,
      model: parts.model ?? null,
      wakeAfterMs: parts.wakeAfterMs ?? null,
      ids: parts.ids,
      ...(parts.readCarriedJob === undefined ? {} : { readCarriedJob: parts.readCarriedJob }),
      codeRunner: parts.code ?? null,
      clock: parts.clock,
      ...(parts.onUpdate === undefined ? {} : { onUpdate: parts.onUpdate }),
      ...(parts.addedRows === undefined ? {} : { addedRows: parts.addedRows }),
      ...(parts.buildAddedFeatures === undefined
        ? {}
        : { buildAddedFeatures: parts.buildAddedFeatures }),
      fileStorage: parts.fileStorage ?? null,
      vaultSend: parts.network?.fetch ?? null,
    });
  } catch (error) {
    void search.close();
    throw error;
  }

  const features = built.features;
  const services = built.services;

  return {
    built,
    closeSearch: () =>
      closeNixieSearch(search, { clock: parts.clock, timeoutMs: NIXIE_STOP_TIMEOUT_MS }),
    features,
    services,
    capabilities: built.capabilities,
    policy: built.ruling.policy(
      buildNixieConsent(
        actors,
        () => parts.zone,
        () => listOperations(features, services),
        {
          readShortID: built.assistant.readShortID,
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
