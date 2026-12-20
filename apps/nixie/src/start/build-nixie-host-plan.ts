import { AGENT_SUBJECTS, toThreadRef } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Clock, HostPlan, IDSource, KeyRing } from '@heynixie/kernel';
import { MEMORY_SEARCH_OWNER } from '@heynixie/memory';
import type { WriteUpdate } from '@heynixie/model-loop';
import type { Encoder } from '@heynixie/search';
import type { Store } from '@heynixie/storage';
import type { CarriedJob } from '@heynixie/tasks';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildNixieSearch } from '../search/build-nixie-search.ts';
import { closeNixieSearch } from '../search/close-nixie-search.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import type { NixieModelDeps } from './build-nixie-features.ts';
import { buildNixieFeatures } from './build-nixie-features.ts';
import { buildNixieServices } from './build-nixie-services.ts';
import { NIXIE_ACTOR_ROLES, NIXIE_STOP_TIMEOUT_MS, RESULTS_KEPT_MS } from './constants.ts';
import { makeCapabilityFor } from './make-capability-for.ts';
import { pickNixieActors } from './pick-nixie-actors.ts';
import type { NixieActors } from './pick-nixie-actors.ts';

export type NixieFeatures = ReturnType<typeof buildNixieFeatures>;

export interface NixieWorkerFailure {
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
}

export interface NixiePlanOptions {
  // The IANA zone a rule's local time reads in, such as Australia/Sydney.
  readonly zone: string;

  // The name the owner's messages show the model. Left out, it is v1's default.
  readonly ownerName?: string;

  // How long the conversation idles before the clock wakes it. Left out, the clock stays off.
  readonly wakeAfterMs?: number;
}

export interface NixieHostPlan {
  readonly plan: HostPlan<NixieFeatures['features']>;
  readonly built: NixieFeatures;

  // Every operation a capability granted at run time may reach, such as a task's, for a host that
  // binds the assistant itself.
  readonly operations: ReadonlySet<string>;

  // The installation's actors once a host started from the plan bound them, or null before.
  readonly readActors: () => NixieActors | null;

  // Closes the plan's search. Run it after the host stops, or after it fails to start.
  // Waits at most the host's stop timeout, and returns what is still closing in the stop report's
  // words.
  readonly closeSearch: () => Promise<readonly string[]>;
}

const POLICY_TIMEOUT_MS = 5000;

// The standard distribution's host plan on a store that is open and locked, under the policy the
// rules build. Install, start and the one-time import each start a host from it.
export function buildNixieHostPlan(
  store: Store,
  keyRing: KeyRing,
  options: NixiePlanOptions,
  deps: NixieHostDeps,
): NixieHostPlan {
  const search = buildNixieSearch({
    owners: [MEMORY_SEARCH_OWNER],
    encoder: deps.encoder ?? null,
    report: (failure) => {
      console.warn('search', failure);
    },
  });

  // A throw before the host exists leaves no one to close the search, so close it here.
  let built: ReturnType<typeof buildNixieFeatures>;

  try {
    built = buildNixieFeatures({
      search,
      zone: () => options.zone,
      ownerName: options.ownerName ?? null,
      model: deps.model ?? null,
      wakeAfterMs: options.wakeAfterMs ?? null,
      ids: deps.ids,
      ...(deps.readCarriedJob === undefined ? {} : { readCarriedJob: deps.readCarriedJob }),
      codeRunner: deps.code ?? null,
      clock: deps.clock,
      ...(deps.onUpdate === undefined ? {} : { onUpdate: deps.onUpdate }),
    });
  } catch (error) {
    void search.close();
    throw error;
  }

  let bound: NixieActors | null = null;

  // A task's capability reaches the kernel's withdraw beside its features' operations.
  const operations = new Set([
    ...built.features.flatMap((feature) => Object.keys(feature.operations)),
    'kernel.withdraw',
  ]);

  return {
    built,
    operations,
    readActors: () => bound,
    closeSearch: () =>
      closeNixieSearch(search, { clock: deps.clock, timeoutMs: NIXIE_STOP_TIMEOUT_MS }),
    plan: {
      store,
      keyRing,
      clock: deps.clock,
      ids: deps.ids,
      features: built.features,
      services: buildNixieServices(options.zone),
      policy: built.ruling.policy(
        buildNixieConsent(
          () => bound,
          () => options.zone,
        ),
      ),
      policyTimeoutMs: POLICY_TIMEOUT_MS,
      resultsKeptMs: RESULTS_KEPT_MS,
      actors: NIXIE_ACTOR_ROLES,
      outbox: { get: () => built.assistant.outbox },
      coreSubjects: [AGENT_SUBJECTS],
      bind: (host) => {
        const actors = pickNixieActors(host.actors);

        bound = actors;

        built.assistant.bind({
          capability: host.capability(bound.assistant, built.assistant.reach, {
            cause: [toThreadRef(CONVERSATION_THREAD_ID)],
          }),
          shortIDs: host.shortIDs,
          runRead: host.readPorts,
          readMemoryContext: (input, cause) =>
            host
              .capability(actors.assistant, ['memory.context'], { cause })
              .act('memory.context', input),
          assistantActorID: actors.assistant.id,
          ownerActorID: actors.owner.id,
          capabilityFor: makeCapabilityFor(host, actors.assistant, operations),
        });

        built.ruling.bind(host, built.features);
      },
    },
  };
}
