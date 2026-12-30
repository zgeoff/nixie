import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import { SUMMARY_ROLE } from '@heynixie/calls';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Participant } from '@heynixie/conversation';
import type { WiredRead } from '@heynixie/kernel';
import type { createModels } from '@heynixie/models';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { readOriginalProfile } from './read-original-profile.ts';
import { readProfileModel } from './read-profile-model.ts';

type ModelChoice<Profile> = ReturnType<typeof createModels<Profile>>;

interface ProfileNeeds<Profile> {
  readonly registry: ReturnType<typeof buildNixieAgents>;
  readonly originalActorID: string;
  readonly readParticipation: (wired: WiredRead, inboxID: string) => Promise<Participant | null>;
  readonly modelChoice: ModelChoice<Profile>;
  readonly modelOptions: Pick<
    Parameters<ModelChoice<Profile>['buildAgentModel']>[0],
    'readSandboxHost' | 'onRequestPriced' | 'log'
  >;
}

export function buildProfilePorts<Profile>(needs: ProfileNeeds<Profile>) {
  const readProfile = (wired: WiredRead, threadID: string) =>
    readOriginalProfile(wired, threadID, needs.registry, needs.originalActorID);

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

  const reader = {
    model,
    readProfile,
    readModel: needs.modelChoice.readModel,
    readSandboxHost: needs.modelOptions.readSandboxHost,
  };

  return {
    model: {
      ...model,
      readModel: async (wired: WiredRead, asked: Parameters<typeof model.readModel>[1]) =>
        (await needs.readParticipation(wired, asked.threadID)) === null
          ? readProfileModel(reader, wired, asked)
          : model.readModel(wired, asked),
    },
    readContextAccess: async (wired: WiredRead, threadID: string) => {
      const member = await needs.readParticipation(wired, threadID);

      const agent =
        member === null
          ? await readProfile(wired, threadID)
          : await needs.registry.readAgent(wired, member.agentID);

      if (agent !== null && agent.kind !== 'active') {
        return null;
      }

      const allowed = agent?.access.kind === 'listed' ? agent.access.operations : undefined;

      return {
        actorID: agent?.identity.actor.id ?? needs.originalActorID,
        memory: agent?.profile.hasMemory ?? true,

        // an agent added to the conversation reads it from an inbox of its own
        hearsNews: (member?.threadID ?? threadID) === CONVERSATION_THREAD_ID,
        recall: allowed?.includes('memory.recall') ?? true,
        skills: allowed?.includes('skills.read') ?? true,
        moments: allowed?.includes('moments.read') ?? true,
        connectionStatus: true,
        modelStatus: true,
      };
    },
  };
}
