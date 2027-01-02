import type { HostPlan } from '@heynixie/kernel';
import { withSecrets } from '@heynixie/secrets';
import { CAPSOLVER_HOST } from '@heynixie/solver-capsolver';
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

  const plan: HostPlan<NixieTables['features'], typeof services> & {
    readonly services: typeof services;
  } = {
    features: tables.features,
    services,
    capabilities,
    policy: built.assistant.agents.guardPolicy(guarded),
    findGrant: built.assistant.agents.directory.findGrant,
    importActors: () =>
      built.assistant.agents.directory
        .listAgents()
        .filter((agent) => agent.actorSource !== 'kernel')
        .map((agent) => {
          const actor = { id: agent.actorID, label: 'an agent' };
          const state = agent.state;

          if (agent.actorSource !== 'installation') {
            return { actor, state };
          }

          return {
            actor,
            state,
            role: 'assistant',
            onImport: (wired) =>
              built.assistant.writePreAgentItems(
                wired,
                plan.features,
                agent.registeredSeq,
                agent.agentID,
              ),
          };
        }),
    formerOperations: new Map([['calls.connect', 'calls']]),
    upgrade: async (wired) => {
      await built.modelChoice.importText(wired);

      const pictures = await built.imaging.readLegacy(wired);

      const bindings = new Map<string, { provider: string; connectionID: string | null }>();

      for (const key of pictures) {
        const provider = key.provider === 'openai' ? 'openai-key' : key.provider;

        const imported = await built.modelChoice.importKey(
          wired,
          {
            ref: key.ref,
            eventID: key.eventID,
            subjectID: key.subjectID,
            slot: `pictures/${key.provider}`,
            provider,
            purpose: 'pictures',
            from: 'images/provider-key/',
            actionID: null,
          },
          built.secretsService.transfer,
        );

        if (imported.kind === 'converted') {
          bindings.set(key.provider, { provider, connectionID: imported.connectionID });
        }
      }

      if (bindings.size > 0) {
        await built.imaging.bindLegacy(wired, bindings);
      }

      const speech = await built.calls.readLegacy(wired);

      if (speech !== null) {
        const result = await built.modelChoice.importKey(
          wired,
          {
            ...speech,
            slot: 'live-speech',
            from: 'calls/speech-key/',
            provider: 'xai',
            purpose: 'live-speech',
          },
          built.secretsService.transfer,
        );

        if (result.kind === 'converted' && result.connectionID !== null) {
          await built.calls.bindLegacy(wired, result.connectionID);
        }
      }

      const old = await built.recordings.readLegacy(wired);

      if (old !== null) {
        const result = await built.modelChoice.importKey(
          wired,
          {
            ...old,
            slot: 'recordings',
            from: 'recordings/listener-key/',
            provider: 'gemini',
            purpose: 'recordings',
          },
          built.secretsService.transfer,
        );

        if (result.kind === 'converted' && result.connectionID !== null) {
          await built.recordings.bindLegacy(wired, result.connectionID);
        }
      }
    },
    onAnswered: built.ruling.recordAnswer,
    policyTimeoutMs: POLICY_TIMEOUT_MS,
    authority: {
      questionAccess: (id) => (id === actors.owner.id || id === actors.host.id ? 'answer' : 'read'),
      coversContact: (id, _action, work) => work === undefined && id === actors.owner.id,
    },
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

  const initialize = makeStarterRules(buildNixieStarterRules(CAPSOLVER_HOST), ALWAYS_ASK);

  return { plan, capabilities, initialize, built };
}
