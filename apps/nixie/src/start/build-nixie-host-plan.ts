import { AGENT_SUBJECTS, toThreadRef } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Clock, HostPlan, IDSource, KeyRing } from '@heynixie/kernel';
import type { CopyLimits, WriteUpdate } from '@heynixie/model-loop';
import { search } from '@heynixie/search';
import type { Encoder } from '@heynixie/search';
import type { Store } from '@heynixie/storage';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import type { CarriedJob } from '@heynixie/tasks';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildNixieConsent } from './build-nixie-consent.ts';
import type { NixieModelDeps } from './build-nixie-features.ts';
import { buildNixieFeatures } from './build-nixie-features.ts';
import { NIXIE_ACTOR_ROLES } from './constants.ts';
import { makeCapabilityFor } from './make-capability-for.ts';
import { pickNixieActors } from './pick-nixie-actors.ts';
import type { NixieActors } from './pick-nixie-actors.ts';

export type NixieFeatures = ReturnType<typeof buildNixieFeatures>;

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

  // How long copies of model requests stay. Left out, nixie keeps none. They need the files service.
  readonly copies?: CopyLimits;

  // Polls each thread from the loop, as before the threads service. Only a comparison sets it.
  readonly isPolled?: true;

  // Gets each step of every thread's running turn, such as the previews the served live stream
  // carries. Left out, nobody watches.
  readonly onUpdate?: WriteUpdate;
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

  // The installation's actors once a host started from the plan bound them, or null before.
  readonly readActors: () => NixieActors | null;
}

const POLICY_TIMEOUT_MS = 5000;

// A year, as v1 kept them.
const RESULTS_KEPT_MS = 365 * 24 * 60 * 60 * 1000;

// The standard distribution's host plan on a store that is open and locked, under the policy the
// rules build. Install, start and the one-time import each start a host from it.
export function buildNixieHostPlan(
  store: Store,
  keyRing: KeyRing,
  options: NixiePlanOptions,
  deps: NixieHostDeps,
): NixieHostPlan {
  const built = buildNixieFeatures({
    zone: () => options.zone,
    ownerName: options.ownerName ?? null,
    model: deps.model ?? null,
    wakeAfterMs: options.wakeAfterMs ?? null,
    ids: deps.ids,
    ...(deps.readCarriedJob === undefined ? {} : { readCarriedJob: deps.readCarriedJob }),
    codeRunner: deps.code ?? null,
    clock: deps.clock,
    ...(deps.copies === undefined ? {} : { copies: deps.copies }),
    ...(deps.isPolled === undefined ? {} : { isPolled: deps.isPolled }),
    ...(deps.onUpdate === undefined ? {} : { onUpdate: deps.onUpdate }),
  });

  let bound: NixieActors | null = null;

  const operations = new Set(
    [...built.owners, ...built.features].flatMap((feature) => Object.keys(feature.operations)),
  );

  return {
    built,
    readActors: () => bound,
    plan: {
      store,
      keyRing,
      clock: deps.clock,
      ids: deps.ids,
      features: built.features,
      services: [
        ...built.services,
        search({
          openKeywordIndex,
          encoder: deps.encoder ?? null,
          report: (failure) => {
            console.warn('search', failure);
          },
        }),
      ],
      policy: built.signIn.policy(
        built.ruling.policy(
          buildNixieConsent(
            () => bound,
            () => options.zone,
          ),
        ),
      ),
      policyTimeoutMs: POLICY_TIMEOUT_MS,
      resultsKeptMs: RESULTS_KEPT_MS,
      actors: NIXIE_ACTOR_ROLES,
      outbox: { get: () => built.threading?.outbox ?? built.assistant.outbox },
      coreSubjects: built.threading === null ? [AGENT_SUBJECTS] : [],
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

        built.ruling.bind(host, [...built.owners, ...built.features]);
      },
    },
  };
}
