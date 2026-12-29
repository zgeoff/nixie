import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import type { OrdinaryOptions } from '@heynixie/conversation';
import type { FilesService } from '@heynixie/files';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { createModels } from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { Actors } from '../start/types.ts';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { readAgentsInstalled } from './read-agents-installed.ts';

interface OrdinaryWiring {
  readonly actors: Actors;
  readonly readRegistry: () => ReturnType<typeof buildNixieAgents>;
  readonly models: ReturnType<typeof createModels<ProviderProfile>>;
  readonly files: FilesService;
  readonly scrubText: OrdinaryOptions['scrubText'];
  readonly stopMembershipTriggers: NonNullable<OrdinaryOptions['stopMembershipTriggers']>;
  readonly slots?: number;
}

export function buildOrdinaryOptions(wiring: OrdinaryWiring): OrdinaryOptions {
  return {
    userID: wiring.actors.owner.id,
    agentSubjectType: AGENT_SUBJECT_TYPE,
    originalAgentID: async (wired) => {
      if (!readAgentsInstalled(wired)) {
        return null;
      }

      const original = await wiring.readRegistry().readByActor(wired, wiring.actors.assistant.id);

      return original.kind === 'missing' ? null : original.identity.agentID;
    },
    readAgentID: async (wired, actorID) => {
      const profile = await wiring.readRegistry().readByActor(wired, actorID);

      return profile.kind === 'active' ? profile.identity.agentID : null;
    },
    readAgentName: async (wired, agentID) => {
      const agent = await wiring.readRegistry().readAgent(wired, agentID);

      return agent.kind === 'active' ? agent.profile.name : null;
    },
    resolveAgent: async (wired, choice, action) => {
      const registry = wiring.readRegistry();

      const defaultAgentID =
        choice.agentID === undefined ? await registry.readDefault(wired) : null;

      const agentID = choice.agentID ?? defaultAgentID;

      if (agentID === null) {
        return null;
      }

      const worker = await registry.resolveWorker(wired, agentID);

      if (worker.kind !== 'active') {
        return null;
      }

      if (choice.model !== undefined) {
        const available = await wiring.models.listAgentModels(wired, {
          actor: action?.actor ?? wiring.actors.owner,
          agentID,
        });

        if (available?.some((model) => model.name === choice.model) !== true) {
          return null;
        }
      }

      return { agentID };
    },
    giveWithoutRecipients: (wired, delivery) => {
      const message = delivery.message;
      const action = delivery.action;
      const fileIDs = message.words.fileIDs ?? [];

      if (fileIDs.length === 0) {
        return Promise.resolve(null);
      }

      invariant(action !== null, 'only an authenticated post can give files');

      return wiring.files.giveIDs(wired, {
        threadID: delivery.sourceInboxID,
        message: { type: 'conversation.message', id: message.messageID },
        from: { kind: 'action', action },
        fileIDs,
        maybeFileIDs: [],
      });
    },
    scrubText: wiring.scrubText,
    stopMembershipTriggers: wiring.stopMembershipTriggers,
    slots: Math.max(2, wiring.slots ?? 2),
    userSlots: 1,
  };
}
