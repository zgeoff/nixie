import { AGENT_SUBJECT_TYPE } from '@heynixie/agents';
import { SUMMARY_ROLE } from '@heynixie/calls';
import type { WiredRead } from '@heynixie/kernel';
import type { createModels } from '@heynixie/models';
import { TASKS_FEATURE } from '../start/constants.ts';
import type { buildNixieAgents } from './build-nixie-agents.ts';
import { readOriginalProfile } from './read-original-profile.ts';
import { readProfileModel } from './read-profile-model.ts';

type ModelChoice<Profile> = ReturnType<typeof createModels<Profile>>;

interface ProfileNeeds<Profile> {
  readonly registry: ReturnType<typeof buildNixieAgents>;
  readonly originalActorID: string;
  readonly modelChoice: ModelChoice<Profile>;
  readonly modelOptions: Pick<
    Parameters<ModelChoice<Profile>['buildAgentModel']>[0],
    'readSandboxHost' | 'onRequestPriced' | 'log'
  >;
  readonly readTaskModel: (wired: WiredRead, threadID: string) => Promise<string | null>;
}

export function buildProfilePorts<Profile>(needs: ProfileNeeds<Profile>) {
  const readProfile = (wired: WiredRead, threadID: string) =>
    readOriginalProfile(wired, threadID, needs.registry, needs.originalActorID);

  const model = needs.modelChoice.buildAgentModel({
    ...needs.modelOptions,
    tasks: { feature: TASKS_FEATURE, readTaskModel: needs.readTaskModel },
    askRoles: { [SUMMARY_ROLE]: 'conversation' },
    alsoWakesOn: ['rules.rule', AGENT_SUBJECT_TYPE],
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
      readModel: (wired: WiredRead, asked: Parameters<typeof model.readModel>[1]) =>
        readProfileModel(reader, wired, asked),
    },
    readSharedMemory: async (wired: WiredRead, threadID: string) => {
      const profile = await readProfile(wired, threadID);

      return profile === null || (profile.kind === 'active' && profile.profile.sharedMemory);
    },
  };
}
