import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import { SUMMARY_ROLE } from '@heynixie/calls';
import type { Participant } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import type { createModels } from '@heynixie/models';
import type { ReadCallParent } from '../types.ts';
import type { buildNixieAgents } from './build-nixie-agents.ts';

type ModelChoice<Profile> = ReturnType<typeof createModels<Profile>>;

interface ProfileNeeds<Profile> {
  readonly registry: ReturnType<typeof buildNixieAgents>;
  readonly readCallParent: ReadCallParent;
  readonly readParticipation: (wired: WiredRead, inboxID: string) => Promise<Participant | null>;
  readonly modelChoice: ModelChoice<Profile>;
  readonly modelOptions: Pick<
    Parameters<ModelChoice<Profile>['buildAgentModel']>[0],
    'readSandboxHost' | 'onRequestPriced' | 'log'
  >;
}

export function buildProfilePorts<Profile>(needs: ProfileNeeds<Profile>) {
  const readMember = async (wired: WiredRead, threadID: string) => {
    const parent = await needs.readCallParent(wired, threadID);

    return needs.readParticipation(wired, parent?.agentInboxID ?? threadID);
  };

  const model = needs.modelChoice.buildAgentModel({
    ...needs.modelOptions,
    askRoles: { [SUMMARY_ROLE]: 'conversation' },
    alsoWakesOn: ['rules.rule', AGENT_SUBJECT_TYPE, 'conversation.membership'],
    readAgentModels: async (wired, inboxID) => {
      const member = await needs.readParticipation(wired, inboxID);

      if (member === null) {
        return null;
      }

      const worker = await needs.registry.resolveWorker(wired, member.agentID);

      return worker.kind === 'active' ? { override: member.model, preference: worker.model } : null;
    },
  });

  return {
    model,
    readWorker: async (wired: WiredRead, threadID: string) => {
      const member = await readMember(wired, threadID);

      if (member === null) {
        return null;
      }

      const worker = await needs.registry.readAgent(wired, member.agentID);

      return worker.kind === 'active' ? worker.identity.actor : null;
    },
    readContextAccess: async (wired: WiredRead, threadID: string) => {
      const member = await readMember(wired, threadID);

      if (member === null) {
        return null;
      }

      const agent = await needs.registry.readAgent(wired, member.agentID);

      if (agent.kind !== 'active') {
        return null;
      }

      const allowed = agent.access.kind === 'listed' ? agent.access.operations : undefined;

      return {
        actorID: agent.identity.actor.id,
        memory: agent.profile.hasMemory,
        recall: allowed?.includes('memory.recall') ?? true,
        skills: allowed?.includes('skills.read') ?? true,
        moments: allowed?.includes('moments.read') ?? true,
      };
    },
  };
}
