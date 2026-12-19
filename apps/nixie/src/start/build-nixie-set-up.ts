import type { CopyLimits, WriteUpdate } from '@heynixie/agent';
import { listOperations } from '@heynixie/kernel';
import type { Clock, HostSetUp, IDSource, OpenedInstallation } from '@heynixie/kernel';
import type { Replay } from '@heynixie/replay';
import type { Encoder } from '@heynixie/search';
import type { CarriedJob } from '@heynixie/tasks';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildNixieCapabilities } from './build-nixie-capabilities.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import { buildNixieFeatures } from './build-nixie-features.ts';
import type { NixieFeatures, NixieModelDeps } from './build-nixie-features.ts';
import { RESULTS_KEPT_MS } from './constants.ts';
import { pickNixieActors } from './pick-nixie-actors.ts';
import type { NixieRole } from './pick-nixie-actors.ts';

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

  // Replays the model's scripts. Left out, no thread gets the tool.
  readonly replay?: Replay;

  // The model gets the one tool that runs scripts, and no regular ones.
  readonly hasOnlyScripts?: boolean;

  // How long copies of model requests stay. Left out, nixie keeps none. They need the files service.
  readonly copies?: CopyLimits;

  // Gets each step of every thread's running turn, such as the previews the served live stream
  // carries. Left out, nobody watches.
  readonly onUpdate?: WriteUpdate;
}

export interface NixieSetUpOptions {
  // The IANA zone a rule's local time reads in, such as Australia/Sydney.
  readonly zone: string;

  // The name the owner's messages show the model. Left out, it is v1's default.
  readonly ownerName?: string;

  // How long the conversation idles before the clock wakes it. Left out, the clock stays off.
  readonly wakeAfterMs?: number;
}

// What the standard distribution starts on an opened installation. Start, install and the one-time
// import each build it, so all three make the same tables and follow the same rules.
export function buildNixieSetUp(
  installation: OpenedInstallation<NixieRole>,
  options: NixieSetUpOptions,
  deps: NixieHostDeps,
) {
  const actors = pickNixieActors(installation.actors);
  const readZone = () => options.zone;

  const capabilities = buildNixieCapabilities({
    hasCode: deps.code !== undefined,
    hasScripts: deps.replay !== undefined,
  });

  const built = buildNixieFeatures({
    actors,
    operationsFor: capabilities.forKind,
    grantableOperations: buildNixieCapabilities({
      hasCode: true,
      hasScripts: deps.replay !== undefined,
    }).for('tasks'),
    zone: readZone,
    ownerName: options.ownerName ?? null,
    model: deps.model ?? null,
    wakeAfterMs: options.wakeAfterMs ?? null,
    ids: deps.ids,
    codeRunner: deps.code ?? null,
    clock: deps.clock,
    ...(deps.readCarriedJob === undefined ? {} : { readCarriedJob: deps.readCarriedJob }),
    ...(deps.encoder === undefined ? {} : { encoder: deps.encoder }),
    ...(deps.replay === undefined ? {} : { replay: deps.replay }),
    ...(deps.hasOnlyScripts === undefined ? {} : { hasOnlyScripts: deps.hasOnlyScripts }),
    ...(deps.copies === undefined ? {} : { copies: deps.copies }),
    ...(deps.onUpdate === undefined ? {} : { onUpdate: deps.onUpdate }),
  });

  const consent = buildNixieConsent({
    actors,
    operations: () => listOperations(built.features, built.services),
    readZone,
  });

  const setUp = {
    features: built.features,
    services: built.services,
    capabilities,
    policy: built.signIn.policy(built.ruling.policy(consent)),
    resultsKeptMs: RESULTS_KEPT_MS,
    outbox: built.outbox,
  } satisfies HostSetUp<NixieFeatures['features'], NixieFeatures['services']>;

  return { setUp, built, actors, capabilities };
}
