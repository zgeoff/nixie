import type { HostPlan } from '@heynixie/kernel';
import { withSecrets } from '@heynixie/secrets';
import { CAPSOLVER_HOST } from '@heynixie/solver-capsolver';
import { readAgentsInstalled } from '../agents/read-agents-installed.ts';
import { buildNixieStarterRules } from '../rules/build-nixie-starter-rules.ts';
import { makeStarterRules } from '../rules/make-starter-rules.ts';
import type { NixieFeatures } from './build-nixie-features.ts';
import type { NixieTables } from './build-nixie-tables.ts';
import { ALWAYS_ASK, RESULTS_KEPT_MS } from './constants.ts';
import type { Actors, NixieParts } from './types.ts';

export type Nixie = ReturnType<typeof assembleNixie>;

const POLICY_TIMEOUT_MS = 5000;

// The host's plan over the features and the tables, under the policy that the rules build. The devices
// service guards it, so a signed-out device never reaches it.
export function assembleNixie(
  actors: Actors,
  parts: Pick<NixieParts, 'network'>,
  built: NixieFeatures,
  tables: Pick<NixieTables, 'features' | 'capabilities'>,
) {
  const capabilities = tables.capabilities;
  const services = built.services;
  const guarded = built.assistant.guardPolicy(built.ruling.policy);
  const guardedByAgents = built.assistant.agents.guardPolicy(guarded);

  const plan: HostPlan<NixieTables['features'], typeof services> & {
    readonly services: typeof services;
  } = {
    features: tables.features,
    services,
    capabilities,
    policy: (wired, input) =>
      (readAgentsInstalled(wired) ? guardedByAgents : guarded)(wired, input),
    findActor: built.assistant.agents.directory.findActor,
    listActors: built.assistant.agents.directory.listActors,
    onAnswered: built.ruling.recordAnswer,
    readIsWorkResolved: built.ruling.readIsWorkResolved,
    canReadAction: built.assistant.canReadAction,
    policyTimeoutMs: POLICY_TIMEOUT_MS,
    yourActorID: actors.owner.id,
    whenUnknown: { read: 'fail', change: 'ask' },
    resultsKeptMs: RESULTS_KEPT_MS,
    readFileFacts: built.files.readFileFacts,
    scrubText: built.secretsService.scrubText,

    // An event of the vault holds a part of a lock on purpose, which opens nothing once a piece is cut.
    scrubPayload: (event) =>
      built.vault.canHoldSecret(event) ? event.payload : built.secretsService.scrubPayload(event),
    outbox: built.assistant.threads.outbox,
    log: built.log,
    ports: built.ports,
    ...(parts.network === undefined
      ? {}
      : { network: withSecrets(parts.network, built.secretsService.unsealing) }),
  };

  const initialize = makeStarterRules(buildNixieStarterRules(actors, CAPSOLVER_HOST), ALWAYS_ASK);

  return { plan, capabilities, initialize, built };
}
